const database = require("../infra/database.js");
const stripe = require("../infra/stripe.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const planos = require("./planos.js");

// A Assinatura da empresa: o pagamento mensal, por cartão, no Stripe
// (infra/stripe.js). O Shoyu só sabe o que o webhook do Stripe contou: a
// volta do navegador depois do checkout ("?assinatura=feita") não libera
// nada, porque qualquer um pode digitar esse endereço.
//
// Uma por empresa. Quem assinou é o Usuário que acompanha a empresa; a
// assinatura continua da empresa se ele sair.
//
// Em dia, a empresa está no Plano pago (R$ 90 por mês); senão, no gratuito
// (models/planos.js). O pago libera o Shoyu operar na plataforma (ADR
// 0003): acompanhar a disputa, enviar a Proposta e dar Lance. A trava fica
// em models/sessao-na-plataforma.js; o resultado pelo PNCP é grátis.

// As situações do Stripe em que a empresa está em dia. past_due é a fatura
// que falhou e o Stripe ainda está tentando cobrar de novo: a empresa não
// perde o acesso no meio de uma disputa por um cartão recusado uma vez.
const EM_DIA = ["active", "trialing", "past_due"];

class ErroDaAssinatura extends Error {
  constructor(message, { conflito = false } = {}) {
    super(message);
    this.name = "ErroDaAssinatura";
    this.conflito = conflito;
  }
}

function emDia(situacao) {
  return EM_DIA.includes(situacao);
}

async function daEmpresa(empresaId) {
  const resultado = await database.query({
    text: "SELECT * FROM assinaturas WHERE empresa_id = $1;",
    values: [empresaId],
  });

  return resultado.rows[0] ?? null;
}

function paraResposta(linha) {
  if (!linha) return null;

  return {
    situacao: linha.situacao,
    liberada: emDia(linha.situacao),
    valida_ate: linha.valida_ate
      ? new Date(linha.valida_ate).toISOString()
      : null,
  };
}

// O Plano da empresa: "pago" com a Assinatura em dia, senão "gratuito".
async function planoDaEmpresa(empresaId) {
  return planos.planoDa(paraResposta(await daEmpresa(empresaId)));
}

// A mesma regra, numa consulta: verdadeiro quando a empresa da coluna
// `colunaDaEmpresa` está no Plano pago. As situações são as constantes de
// EM_DIA, nunca entrada de fora.
function noPlanoPagoEmSql(colunaDaEmpresa) {
  const situacoes = EM_DIA.map((situacao) => `'${situacao}'`).join(", ");

  return `EXISTS (
    SELECT 1 FROM assinaturas
    WHERE assinaturas.empresa_id = ${colunaDaEmpresa}
      AND assinaturas.situacao IN (${situacoes})
  )`;
}

// O Plano e a Assinatura da empresa que o Usuário acompanha, para o
// painel: { plano: "gratuito" | "pago", assinatura: null | {...} }.
async function situacao(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const assinatura = paraResposta(await daEmpresa(empresa.id));

  return { plano: planos.planoDa(assinatura), assinatura };
}

// O endereço do checkout do Stripe para assinar. Quem já está em dia não
// assina de novo: cuida da assinatura pelo portal.
async function assinar(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const atual = await daEmpresa(empresa.id);

  if (atual && emDia(atual.situacao)) {
    throw new ErroDaAssinatura(
      "A sua empresa já tem a assinatura em dia. Cuide dela pelo portal.",
      { conflito: true },
    );
  }

  // O que o painel mostra é o que o cartão paga: um STRIPE_PRECO trocado
  // (outro valor, outra moeda, anual) não abre o checkout.
  const preco = await stripe.buscarPreco();

  if (!planos.precoConfere(preco)) {
    throw new stripe.ErroDoStripe(
      `Stripe: o preço ${process.env.STRIPE_PRECO} não é o do Plano pago (${planos.precoPorMes()}, em BRL, ativo).`,
    );
  }

  return stripe.abrirCheckout({
    empresaId: empresa.id,
    usuarioId,
    // Quem já assinou antes volta como o mesmo cliente, com o cartão e as
    // faturas de antes.
    cliente: atual?.cliente_no_stripe ?? null,
    // Um clique duplo no mesmo minuto abre o mesmo checkout.
    idempotencia: `checkout:${empresa.id}:${Math.floor(Date.now() / 60_000)}`,
  });
}

// O endereço do portal do Stripe: trocar cartão, ver as faturas, cancelar.
async function abrirPortal(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const atual = await daEmpresa(empresa.id);

  if (!atual?.cliente_no_stripe) {
    throw new ErroDaAssinatura("A sua empresa ainda não assinou o Shoyu.");
  }

  return stripe.abrirPortal(atual.cliente_no_stripe);
}

async function empresaExiste(tx, empresaId) {
  if (typeof empresaId !== "string") return false;

  const resultado = await tx.query({
    text: "SELECT 1 FROM empresas WHERE id::text = $1;",
    values: [empresaId],
  });

  return resultado.rowCount > 0;
}

// O checkout terminou: liga o cliente e a assinatura do Stripe à empresa.
// A situação vem pelos eventos da assinatura; se este chegar primeiro, a
// linha nasce "incomplete" e com a hora zero, para qualquer evento da
// assinatura passar por cima.
async function checkoutConcluido(tx, sessao) {
  const empresaId = sessao.client_reference_id;

  if (!(await empresaExiste(tx, empresaId))) return;

  await tx.query({
    text: `
      INSERT INTO assinaturas
        (empresa_id, cliente_no_stripe, assinatura_no_stripe, situacao, evento_em)
      VALUES ($1, $2, $3, 'incomplete', to_timestamp(0))
      ON CONFLICT (empresa_id) DO UPDATE SET
        cliente_no_stripe = EXCLUDED.cliente_no_stripe,
        assinatura_no_stripe = EXCLUDED.assinatura_no_stripe,
        atualizada_em = now();
    `,
    values: [empresaId, sessao.customer, sessao.subscription],
  });
}

// Nas versões novas da API, o fim do período fica no item da assinatura.
function fimDoPeriodo(objeto) {
  const segundos =
    objeto.items?.data?.[0]?.current_period_end ?? objeto.current_period_end;

  return Number.isFinite(segundos) ? new Date(segundos * 1000) : null;
}

// A assinatura mudou (criada, renovada, atrasada, cancelada). Só grava o
// evento mais novo que o da linha: o Stripe não garante a ordem. Um evento
// de outra assinatura (uma antiga, cancelada) não derruba a que está em dia.
async function assinaturaMudou(tx, objeto, eventoEm) {
  let empresaId = objeto.metadata?.empresa_id;

  if (!(await empresaExiste(tx, empresaId))) {
    const resultado = await tx.query({
      text: "SELECT empresa_id FROM assinaturas WHERE assinatura_no_stripe = $1;",
      values: [objeto.id],
    });
    empresaId = resultado.rows[0]?.empresa_id;
  }

  if (!empresaId || typeof objeto.status !== "string") return;

  await tx.query({
    text: `
      INSERT INTO assinaturas AS atual
        (empresa_id, usuario_id, cliente_no_stripe, assinatura_no_stripe,
         situacao, valida_ate, evento_em)
      VALUES ($1, (SELECT id FROM usuarios WHERE id::text = $2), $3, $4, $5, $6, $7)
      ON CONFLICT (empresa_id) DO UPDATE SET
        usuario_id = COALESCE(EXCLUDED.usuario_id, atual.usuario_id),
        cliente_no_stripe = EXCLUDED.cliente_no_stripe,
        assinatura_no_stripe = EXCLUDED.assinatura_no_stripe,
        situacao = EXCLUDED.situacao,
        valida_ate = EXCLUDED.valida_ate,
        evento_em = EXCLUDED.evento_em,
        atualizada_em = now()
      WHERE EXCLUDED.evento_em >= atual.evento_em
        AND (
          atual.assinatura_no_stripe IS NULL
          OR atual.assinatura_no_stripe = EXCLUDED.assinatura_no_stripe
          OR NOT (atual.situacao = ANY($8))
        );
    `,
    values: [
      empresaId,
      objeto.metadata?.usuario_id ?? null,
      objeto.customer,
      objeto.id,
      objeto.status,
      fimDoPeriodo(objeto),
      eventoEm,
      EM_DIA,
    ],
  });
}

const TRATADORES = {
  "checkout.session.completed": (tx, objeto) => checkoutConcluido(tx, objeto),
  "customer.subscription.created": assinaturaMudou,
  "customer.subscription.updated": assinaturaMudou,
  "customer.subscription.deleted": assinaturaMudou,
};

// Um evento do webhook, já conferido (infra/stripe.js). Cada evento conta
// uma vez só: o id fica em eventos_do_stripe na mesma transação, então um
// evento que falhou no meio volta a valer quando o Stripe reenviar.
// Os outros tipos (invoice.paid, que vai emitir a NFS-e) só ficam anotados.
async function receberEvento(evento) {
  if (typeof evento?.id !== "string" || typeof evento?.type !== "string") {
    return;
  }

  await database.transacao(async (tx) => {
    const novo = await tx.query({
      text: `
        INSERT INTO eventos_do_stripe (id, tipo) VALUES ($1, $2)
        ON CONFLICT (id) DO NOTHING RETURNING id;
      `,
      values: [evento.id, evento.type],
    });

    if (novo.rowCount === 0) return;

    const tratar = TRATADORES[evento.type];
    const objeto = evento.data?.object;

    if (tratar && objeto) {
      await tratar(tx, objeto, new Date(Number(evento.created) * 1000));
    }
  });
}

module.exports = {
  planoDaEmpresa,
  noPlanoPagoEmSql,
  situacao,
  assinar,
  abrirPortal,
  receberEvento,
  ErroDaAssinatura,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
  ErroDoStripe: stripe.ErroDoStripe,
};
