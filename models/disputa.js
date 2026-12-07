const database = require("../infra/database.js");
const comprasGov = require("../infra/compras-gov.js");
const { lerValor } = require("./apresentacao.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const sessaoNaPlataforma = require("./sessao-na-plataforma.js");

// A disputa (issue #93, ADR 0003): na fase de lances, o Shoyu lê em cada
// item o melhor lance, o lance da empresa e a posição dela (a leitura da
// sessão pública, models/sessao-publica.js), e a página de proposta mostra.
// A pessoa pode mudar o Piso de um item: o Shoyu troca na hora o valor final
// mínimo do lance automático na plataforma e grava no histórico.
//
// O Shoyu nunca dá lance próprio: quem dá os lances é o sistema da
// plataforma, até o valor final mínimo (IN SEGES/ME 73/2022, art. 19, II).
//
// Mudar o Piso aqui é a ordem da pessoa para aquele item: a versão aprovada
// e a enviada passam a ter o Piso novo, sem pedir outro "aprovo" (o resto
// da Proposta não muda, e a plataforma não aceita mais trocá-la, issue
// #91).

class ErroNaDisputa extends Error {
  constructor(message, { conflito = false } = {}) {
    super(message);
    this.name = "ErroNaDisputa";
    this.conflito = conflito;
  }
}

// Por que nada foi mudado na plataforma (models/sessao-na-plataforma.js,
// operar).
const MOTIVOS_SEM_MUDANCA = {
  ocupada:
    "O Shoyu está usando a plataforma agora. Tente de novo em instantes.",
  sem_sessao:
    "O Shoyu não está conectado ao Compras.gov.br: entre na aba Acesso e tente de novo.",
  nao_comecou:
    "O Shoyu não conseguiu entrar no Compras.gov.br e nada foi mudado: veja a aba Acesso e tente de novo.",
  parou:
    "O Shoyu parou no meio e chamou você: confira o valor final mínimo no Compras.gov.br.",
};

function emReais(valor) {
  // O Intl põe um espaço não separável depois do "R$".
  return Number(valor)
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/\s/g, " ");
}

function numeroOuNulo(valor) {
  return valor === null || valor === undefined ? null : Number(valor);
}

// Troca os lances do edital pelos que a leitura viu. `lances`:
// [{ numero_item, melhor_lance, meu_lance, posicao, valor_final_minimo }].
// Item que saiu desta leitura sai da disputa. Sem lances (fora da disputa),
// não mexe: fica a última leitura.
async function guardarLances(
  { usuarioId, empresaId, editalId },
  lances,
  endereco,
) {
  if (!lances?.length) return;

  await database.query({
    text: `
      WITH novos AS (
        INSERT INTO lances_na_disputa
          (usuario_id, empresa_id, edital_id, numero_item, melhor_lance,
           meu_lance, posicao, valor_final_minimo, endereco, lido_em)
        SELECT $1, $2, $3, lance.numero_item, lance.melhor_lance,
          lance.meu_lance, lance.posicao, lance.valor_final_minimo, $5, now()
        FROM jsonb_to_recordset($4::jsonb) AS lance(
          numero_item integer, melhor_lance numeric, meu_lance numeric,
          posicao integer, valor_final_minimo numeric)
        ON CONFLICT (usuario_id, empresa_id, edital_id, numero_item)
          DO UPDATE SET
            melhor_lance = EXCLUDED.melhor_lance,
            meu_lance = EXCLUDED.meu_lance,
            posicao = EXCLUDED.posicao,
            valor_final_minimo = EXCLUDED.valor_final_minimo,
            endereco = EXCLUDED.endereco,
            lido_em = EXCLUDED.lido_em
        RETURNING numero_item
      )
      DELETE FROM lances_na_disputa
      WHERE usuario_id = $1 AND empresa_id = $2 AND edital_id = $3
        AND numero_item NOT IN (SELECT numero_item FROM novos);
    `,
    values: [usuarioId, empresaId, editalId, JSON.stringify(lances), endereco],
  });
}

async function lancesDoEdital(usuarioId, empresaId, editalId) {
  const resultado = await database.query({
    text: `
      SELECT * FROM lances_na_disputa
      WHERE usuario_id = $1 AND empresa_id = $2 AND edital_id = $3
      ORDER BY numero_item;
    `,
    values: [usuarioId, empresaId, editalId],
  });

  return resultado.rows;
}

async function rascunhoDoEdital(usuarioId, empresaId, editalId) {
  const resultado = await database.query({
    text: `
      SELECT * FROM rascunhos_da_proposta
      WHERE usuario_id = $1 AND edital_id = $2 AND empresa_id = $3;
    `,
    values: [usuarioId, editalId, empresaId],
  });

  return resultado.rows[0] ?? null;
}

function pisoDoItem(rascunho, numero) {
  const item = rascunho?.itens.find((cada) => cada.numero_item === numero);

  return item?.piso ?? null;
}

function paraResposta(lances, rascunho) {
  return {
    itens: lances.map((lance) => ({
      numero_item: lance.numero_item,
      melhor_lance: numeroOuNulo(lance.melhor_lance),
      meu_lance: numeroOuNulo(lance.meu_lance),
      posicao: lance.posicao,
      piso: pisoDoItem(rascunho, lance.numero_item),
      lido_em: new Date(lance.lido_em).toISOString(),
    })),
  };
}

// A disputa do edital na empresa que o Usuário acompanha: { itens: [{
// numero_item, melhor_lance, meu_lance, posicao, piso, lido_em }] }, ou
// null fora da disputa (o Shoyu ainda não leu lances).
async function doEdital(usuarioId, editalId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const lances = await lancesDoEdital(usuarioId, empresa.id, editalId);

  if (lances.length === 0) return null;

  return paraResposta(
    lances,
    await rascunhoDoEdital(usuarioId, empresa.id, editalId),
  );
}

// O Piso novo num jsonb de versão (os itens com preço, marca e Piso).
function comPiso(itens, numero, piso) {
  return itens.map((item) =>
    item.numero_item === numero ? { ...item, piso } : item,
  );
}

async function gravarPiso(
  { usuarioId, empresa, editalId, rascunho },
  numero,
  piso,
) {
  const versao = (coluna) =>
    rascunho[coluna]
      ? JSON.stringify({
          ...rascunho[coluna],
          itens: comPiso(rascunho[coluna].itens, numero, piso),
        })
      : null;

  await database.query({
    text: `
      UPDATE rascunhos_da_proposta
      SET itens = $4, aprovacao = $5, envio_versao = $6, atualizado_em = now()
      WHERE usuario_id = $1 AND edital_id = $2 AND empresa_id = $3;
    `,
    values: [
      usuarioId,
      editalId,
      empresa.id,
      JSON.stringify(comPiso(rascunho.itens, numero, piso)),
      versao("aprovacao"),
      versao("envio_versao"),
    ],
  });
  await database.query({
    text: `
      UPDATE lances_na_disputa SET valor_final_minimo = $5
      WHERE usuario_id = $1 AND empresa_id = $2 AND edital_id = $3
        AND numero_item = $4;
    `,
    values: [usuarioId, empresa.id, editalId, numero, piso],
  });
}

// Muda o Piso de um item durante a disputa: `numero_item` e `piso` (número
// ou como digitado). Troca o valor final mínimo na plataforma na hora e
// devolve a disputa. Lança ErroNaDisputa (com o motivo) quando o item não
// está na disputa, a Proposta não foi enviada pelo Shoyu, o Piso não é um
// valor maior que zero ou passa do lance atual da empresa, ou a plataforma
// não deixou.
async function mudarPiso(
  usuarioId,
  editalId,
  { numero_item: numero, piso } = {},
) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const lances = await lancesDoEdital(usuarioId, empresa.id, editalId);
  const lance = lances.find((cada) => cada.numero_item === numero);

  if (!lance) {
    throw new ErroNaDisputa(
      "Este item não está na disputa: antes da abertura, mude o Piso na Proposta e aprove de novo.",
    );
  }

  const rascunho = await rascunhoDoEdital(usuarioId, empresa.id, editalId);

  if (rascunho?.envio_estado !== "enviada") {
    throw new ErroNaDisputa(
      "O Shoyu não enviou esta Proposta: mude o valor final mínimo direto no Compras.gov.br.",
    );
  }

  const valor =
    typeof piso === "number"
      ? piso
      : typeof piso === "string"
        ? lerValor(piso)
        : null;

  if (valor === null || !Number.isFinite(valor) || valor <= 0) {
    throw new ErroNaDisputa("O Piso precisa ser um valor maior que zero.");
  }

  const recusar = (meuLance) =>
    new ErroNaDisputa(
      `O Piso de ${emReais(valor)} é maior que o seu lance atual no item ${numero} (${emReais(meuLance)}). O Piso precisa ser no máximo o seu lance.`,
    );

  if (lance.meu_lance !== null && valor > Number(lance.meu_lance)) {
    throw recusar(lance.meu_lance);
  }

  const operacao = await sessaoNaPlataforma.operar(
    { usuarioId, empresaId: empresa.id, cnpj: empresa.cnpj },
    (pagina, registrar, { cpf }) =>
      comprasGov.mudarValorFinalMinimo(pagina, {
        endereco: lance.endereco,
        cnpj: empresa.cnpj,
        cpf,
        numero,
        piso: valor,
        registrar,
      }),
  );

  if (!operacao.feito) {
    throw new ErroNaDisputa(MOTIVOS_SEM_MUDANCA[operacao.motivo], {
      conflito: true,
    });
  }

  // O lance da empresa baixou desde a última leitura: a tela manda.
  if (operacao.retorno.recusado) throw recusar(operacao.retorno.meuLance);

  await gravarPiso({ usuarioId, empresa, editalId, rascunho }, numero, valor);

  return doEdital(usuarioId, editalId);
}

module.exports = {
  guardarLances,
  doEdital,
  mudarPiso,
  ErroNaDisputa,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
