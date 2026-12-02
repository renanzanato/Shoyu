const crypto = require("node:crypto");
const stripe = require("../../../infra/stripe.js");

// A conferência da assinatura do webhook do Stripe: é ela que impede alguém
// de dizer ao Shoyu que uma empresa pagou.
const SEGREDO = "whsec_segredo_de_teste";
const AGORA = Date.UTC(2026, 11, 2, 12, 0, 0);
const T = Math.floor(AGORA / 1000);
const CORPO = Buffer.from(
  '{"id":"evt_1","type":"customer.subscription.updated"}',
);

function assinar(corpo, { t = T, segredo = SEGREDO } = {}) {
  const hex = crypto
    .createHmac("sha256", segredo)
    .update(`${t}.${corpo}`)
    .digest("hex");

  return `t=${t},v1=${hex}`;
}

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = SEGREDO;
});

afterEach(() => {
  delete process.env.STRIPE_WEBHOOK_SECRET;
});

test("aceita o corpo assinado com o segredo do endpoint", () => {
  expect(stripe.assinaturaValida(CORPO, assinar(CORPO), AGORA)).toBe(true);
});

test("aceita quando uma das assinaturas v1 confere (troca de segredo)", () => {
  const boa = assinar(CORPO).split(",")[1];
  const cabecalho = `t=${T},v1=${"0".repeat(64)},${boa}`;

  expect(stripe.assinaturaValida(CORPO, cabecalho, AGORA)).toBe(true);
});

test("recusa o corpo trocado depois de assinado", () => {
  const outro = Buffer.from(CORPO.toString().replace("evt_1", "evt_2"));

  expect(stripe.assinaturaValida(outro, assinar(CORPO), AGORA)).toBe(false);
});

test("recusa a assinatura feita com outro segredo", () => {
  expect(
    stripe.assinaturaValida(
      CORPO,
      assinar(CORPO, { segredo: "whsec_outro" }),
      AGORA,
    ),
  ).toBe(false);
});

test("recusa o evento assinado há mais de 5 minutos (reenvio gravado)", () => {
  const velho = assinar(CORPO, { t: T - 301 });

  expect(stripe.assinaturaValida(CORPO, velho, AGORA)).toBe(false);
});

test("recusa cabeçalho ausente ou torto", () => {
  expect(stripe.assinaturaValida(CORPO, undefined, AGORA)).toBe(false);
  expect(stripe.assinaturaValida(CORPO, "lixo", AGORA)).toBe(false);
  expect(stripe.assinaturaValida(CORPO, `t=${T}`, AGORA)).toBe(false);
  expect(stripe.assinaturaValida(CORPO, "t=abc,v1=00", AGORA)).toBe(false);
});

test("sem o segredo configurado, recusa tudo (nem a chave vazia vale)", () => {
  delete process.env.STRIPE_WEBHOOK_SECRET;

  expect(
    stripe.assinaturaValida(CORPO, assinar(CORPO, { segredo: "" }), AGORA),
  ).toBe(false);
});
