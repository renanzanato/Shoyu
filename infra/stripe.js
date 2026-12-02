const crypto = require("node:crypto");

// Stripe: o pagamento da Assinatura, por cartão, todo mês. Só a parte do
// Stripe: abrir o checkout, abrir o portal e conferir o webhook. A regra
// (quem está liberado) fica em models/assinatura.js.
//
// O cartão é digitado na página do Stripe (Checkout) e nunca passa pelo
// Shoyu. Trocar cartão, ver as faturas e cancelar ficam no portal do
// Stripe (Customer Portal).
//
// Variáveis:
// - STRIPE_SECRET_KEY: a chave secreta (de preferência uma chave restrita,
//   com escrita só em Checkout Sessions e Customer Portal).
// - STRIPE_WEBHOOK_SECRET: o segredo do endpoint do webhook (whsec_...).
// - STRIPE_PRECO: o id do preço mensal do plano (price_...), criado no
//   painel do Stripe.
// - SHOYU_URL: para onde a pessoa volta depois do checkout e do portal.
const API = "https://api.stripe.com/v1";

const TEMPO_MAXIMO_DA_CHAMADA_MS = 15_000;

// Quanto tempo uma assinatura do webhook vale. Mais velha que isso, pode
// ser um evento gravado e reenviado por outra pessoa. É o padrão do Stripe.
const TOLERANCIA_DA_ASSINATURA_S = 300;

class ErroDoStripe extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDoStripe";
  }
}

// Para abrir o checkout e o portal. O webhook só precisa do segredo dele.
function exigirConfiguracao() {
  const faltando = ["STRIPE_SECRET_KEY", "STRIPE_PRECO", "SHOYU_URL"].filter(
    (nome) => !process.env[nome],
  );

  if (faltando.length > 0) {
    throw new ErroDoStripe(
      `Stripe não configurado: falta ${faltando.join(", ")}.`,
    );
  }
}

// { a: { b: 1 } } vira "a[b]=1", como a API do Stripe recebe.
function formulario(campos, prefixo = "", partes = new URLSearchParams()) {
  for (const [chave, valor] of Object.entries(campos)) {
    if (valor === undefined || valor === null) continue;

    const nome = prefixo ? `${prefixo}[${chave}]` : chave;

    if (typeof valor === "object") formulario(valor, nome, partes);
    else partes.append(nome, String(valor));
  }

  return partes;
}

// `idempotencia`: a mesma chave no mesmo pedido devolve o mesmo resultado
// em vez de criar outro (um clique duplo não abre dois checkouts).
// Sem `campos`, é um GET (leitura).
async function chamar(caminho, campos, idempotencia) {
  exigirConfiguracao();

  let resposta;

  try {
    resposta = await fetch(`${API}${caminho}`, {
      method: campos ? "POST" : "GET",
      headers: {
        authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        ...(campos
          ? { "content-type": "application/x-www-form-urlencoded" }
          : {}),
        ...(idempotencia ? { "idempotency-key": idempotencia } : {}),
      },
      ...(campos ? { body: formulario(campos).toString() } : {}),
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (erro) {
    throw new ErroDoStripe(
      `Stripe: ${caminho} não respondeu (${erro.message}).`,
    );
  }

  const corpo = await resposta.json().catch(() => ({}));

  if (!resposta.ok) {
    throw new ErroDoStripe(
      `Stripe: ${caminho} respondeu ${resposta.status} (${corpo?.error?.message ?? "sem detalhe"}).`,
    );
  }

  return corpo;
}

// O preço de STRIPE_PRECO como o Stripe tem: { unit_amount, currency,
// recurring: { interval, interval_count }, active }.
async function buscarPreco() {
  exigirConfiguracao();

  return chamar(`/prices/${encodeURIComponent(process.env.STRIPE_PRECO)}`);
}

// O endereço do checkout da assinatura mensal, só cartão. A empresa vai
// nos metadados da assinatura: é por eles que o webhook sabe de quem é.
async function abrirCheckout({ empresaId, usuarioId, cliente, idempotencia }) {
  const voltar = `${process.env.SHOYU_URL}/app`;
  const sessao = await chamar(
    "/checkout/sessions",
    {
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [{ price: process.env.STRIPE_PRECO, quantity: 1 }],
      client_reference_id: empresaId,
      customer: cliente ?? undefined,
      subscription_data: {
        metadata: { empresa_id: empresaId, usuario_id: usuarioId },
      },
      locale: "pt-BR",
      success_url: `${voltar}?assinatura=feita#acesso`,
      cancel_url: `${voltar}?assinatura=cancelada#acesso`,
    },
    idempotencia,
  );

  return sessao.url;
}

// O endereço do portal do cliente: trocar cartão, faturas e cancelar.
async function abrirPortal(cliente) {
  const sessao = await chamar("/billing_portal/sessions", {
    customer: cliente,
    return_url: `${process.env.SHOYU_URL}/app#acesso`,
  });

  return sessao.url;
}

// O Stripe assina "<t>.<corpo cru>" com HMAC-SHA256 e o segredo do
// endpoint, no cabeçalho Stripe-Signature: "t=<segundos>,v1=<hex>[,v1=...]".
// Sem isso, qualquer um poderia dizer ao Shoyu que uma empresa pagou.
function assinaturaValida(corpoBruto, cabecalho, agora = Date.now()) {
  const segredo = process.env.STRIPE_WEBHOOK_SECRET;

  // Sem segredo, a assinatura seria um HMAC com chave vazia, que qualquer
  // um calcula: o webhook recusa tudo.
  if (!segredo || typeof cabecalho !== "string") return false;

  const partes = cabecalho.split(",").map((parte) => parte.split("="));
  const t = partes.find(([chave]) => chave === "t")?.[1];
  const assinaturas = partes
    .filter(([chave]) => chave === "v1")
    .map(([, valor]) => Buffer.from(valor ?? "", "hex"));

  if (!/^\d+$/.test(t ?? "") || assinaturas.length === 0) return false;
  if (Math.abs(agora / 1000 - Number(t)) > TOLERANCIA_DA_ASSINATURA_S) {
    return false;
  }

  const esperada = crypto
    .createHmac("sha256", segredo)
    .update(`${t}.`)
    .update(corpoBruto)
    .digest();

  return assinaturas.some(
    (recebida) =>
      recebida.length === esperada.length &&
      crypto.timingSafeEqual(recebida, esperada),
  );
}

exports.ErroDoStripe = ErroDoStripe;
exports.buscarPreco = buscarPreco;
exports.abrirCheckout = abrirCheckout;
exports.abrirPortal = abrirPortal;
exports.assinaturaValida = assinaturaValida;
