import crypto from "node:crypto";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import rotaDaAssinatura from "pages/api/v1/minha-empresa/assinatura/index.js";
import rotaDoPortal from "pages/api/v1/minha-empresa/assinatura/portal.js";
import webhook, { config } from "pages/api/v1/webhooks/stripe.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// O pagamento da Assinatura pelo Stripe. O Stripe é simulado (fetch) e os
// eventos do webhook são assinados aqui, com um segredo de mentira.
const CNPJ = "26546841000192";
const TELEFONES = ["+5500000001201", "+5500000001202"];
const SEGREDO = "whsec_segredo_do_teste_de_pagamento";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query(
    "DELETE FROM eventos_do_stripe WHERE id LIKE 'evt_teste_%';",
  );
}

let chamadasAoStripe;
let precoNoStripe;

// O preço do Plano pago como o Stripe devolve: R$ 90 por mês.
const PRECO_DE_90 = {
  id: "price_mensal_de_teste",
  active: true,
  currency: "brl",
  unit_amount: 9000,
  recurring: { interval: "month", interval_count: 1 },
};

beforeEach(async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_de_mentira";
  process.env.STRIPE_WEBHOOK_SECRET = SEGREDO;
  process.env.STRIPE_PRECO = "price_mensal_de_teste";
  process.env.SHOYU_URL = "https://shoyu.teste";
  chamadasAoStripe = [];
  precoNoStripe = PRECO_DE_90;

  jest.spyOn(global, "fetch").mockImplementation(async (url, opcoes) => {
    chamadasAoStripe.push({
      url,
      metodo: opcoes.method,
      cabecalhos: opcoes.headers,
      campos: new URLSearchParams(opcoes.body),
    });

    if (url.includes("/prices/")) {
      return new Response(JSON.stringify(precoNoStripe), { status: 200 });
    }

    const endereco = url.endsWith("/checkout/sessions")
      ? "https://checkout.stripe.com/c/pay/cs_test_1"
      : "https://billing.stripe.com/p/session/test_1";

    return new Response(JSON.stringify({ url: endereco }), { status: 200 });
  });

  await limpar();
});

afterEach(() => {
  for (const nome of [
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PRECO",
    "SHOYU_URL",
  ]) {
    delete process.env[nome];
  }
  jest.restoreAllMocks();
});

afterAll(limpar);

async function entrar({ telefone = TELEFONES[0], comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

async function idDaEmpresa() {
  const resultado = await database.query({
    text: "SELECT id FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });

  return resultado.rows[0].id;
}

let sequencia = 0;

function evento(tipo, objeto, { criado = 1_790_000_000, id } = {}) {
  sequencia += 1;

  return {
    id: id ?? `evt_teste_${sequencia}_${crypto.randomUUID()}`,
    type: tipo,
    created: criado,
    data: { object: objeto },
  };
}

function assinaturaNoStripe(empresaId, status, { id = "sub_1", fim } = {}) {
  return {
    id,
    object: "subscription",
    customer: "cus_1",
    status,
    metadata: { empresa_id: empresaId },
    items: { data: [{ current_period_end: fim ?? 1_792_000_000 }] },
  };
}

function enviar(corpo, { segredo = SEGREDO, cabecalho } = {}) {
  const texto = typeof corpo === "string" ? corpo : JSON.stringify(corpo);
  const t = Math.floor(Date.now() / 1000);
  const hex = crypto
    .createHmac("sha256", segredo)
    .update(`${t}.${texto}`)
    .digest("hex");

  return chamar(webhook, {
    metodo: "POST",
    headers: { "stripe-signature": cabecalho ?? `t=${t},v1=${hex}` },
    corpoBruto: texto,
  });
}

async function situacao(cookies) {
  const resposta = await chamar(rotaDaAssinatura, { cookies });

  return resposta.corpo.assinatura;
}

async function plano(cookies) {
  const resposta = await chamar(rotaDaAssinatura, { cookies });

  return resposta.corpo.plano;
}

// As chamadas que criam algo no Stripe (a leitura do preço fica de fora).
function criacoes() {
  return chamadasAoStripe.filter((chamada) => chamada.metodo === "POST");
}

describe("GET /api/v1/minha-empresa/assinatura", () => {
  test("sem sessão, 401", async () => {
    const resposta = await chamar(rotaDaAssinatura);

    expect(resposta.status).toBe(401);
  });

  test("sem empresa escolhida, 409", async () => {
    const { cookies } = await entrar({ comEmpresa: false });
    const resposta = await chamar(rotaDaAssinatura, { cookies });

    expect(resposta.status).toBe(409);
  });

  test("empresa que nunca assinou: plano gratuito, sem assinatura", async () => {
    const { cookies } = await entrar();
    const resposta = await chamar(rotaDaAssinatura, { cookies });

    expect(resposta.corpo).toEqual({ plano: "gratuito", assinatura: null });
  });

  test("assinatura em dia: plano pago; cancelada: volta ao gratuito", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();

    await enviar(
      evento(
        "customer.subscription.created",
        assinaturaNoStripe(empresaId, "active"),
        { criado: 1_790_000_100 },
      ),
    );
    expect(await plano(cookies)).toBe("pago");

    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(empresaId, "canceled"),
        { criado: 1_790_000_200 },
      ),
    );
    expect(await plano(cookies)).toBe("gratuito");
  });
});

describe("POST /api/v1/minha-empresa/assinatura", () => {
  test("devolve o checkout do Stripe, só cartão, com a empresa nos metadados", async () => {
    const { conta, cookies } = await entrar();
    const resposta = await chamar(rotaDaAssinatura, {
      metodo: "POST",
      cookies,
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual({
      endereco: "https://checkout.stripe.com/c/pay/cs_test_1",
    });

    const [leitura] = chamadasAoStripe;
    const [pedido] = criacoes();
    const empresaId = await idDaEmpresa();

    expect(leitura).toEqual(
      expect.objectContaining({
        url: "https://api.stripe.com/v1/prices/price_mensal_de_teste",
        metodo: "GET",
      }),
    );

    expect(pedido.url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(pedido.cabecalhos.authorization).toBe("Bearer sk_test_de_mentira");
    expect(pedido.cabecalhos["idempotency-key"]).toMatch(
      new RegExp(`^checkout:${empresaId}:`),
    );
    expect(Object.fromEntries(pedido.campos)).toEqual(
      expect.objectContaining({
        mode: "subscription",
        "payment_method_types[0]": "card",
        "line_items[0][price]": "price_mensal_de_teste",
        "line_items[0][quantity]": "1",
        client_reference_id: empresaId,
        "subscription_data[metadata][empresa_id]": empresaId,
        "subscription_data[metadata][usuario_id]": conta.id,
        success_url: "https://shoyu.teste/app?assinatura=feita#acesso",
      }),
    );
  });

  test("a volta do checkout não libera nada: só o webhook", async () => {
    const { cookies } = await entrar();
    await chamar(rotaDaAssinatura, { metodo: "POST", cookies });

    expect(await situacao(cookies)).toBeNull();
  });

  test("empresa com a assinatura em dia não assina de novo (409)", async () => {
    const { cookies } = await entrar();
    await enviar(
      evento(
        "customer.subscription.created",
        assinaturaNoStripe(await idDaEmpresa(), "active"),
      ),
    );

    const resposta = await chamar(rotaDaAssinatura, {
      metodo: "POST",
      cookies,
    });

    expect(resposta.status).toBe(409);
    expect(chamadasAoStripe).toHaveLength(0);
  });

  test.each([
    ["outro valor", { unit_amount: 4900 }],
    ["outra moeda", { currency: "usd" }],
    ["anual", { recurring: { interval: "year", interval_count: 1 } }],
    ["a cada 3 meses", { recurring: { interval: "month", interval_count: 3 } }],
    ["arquivado", { active: false }],
  ])(
    "STRIPE_PRECO que não é R$ 90 por mês (%s): 503 e nenhum checkout",
    async (_, troca) => {
      precoNoStripe = { ...PRECO_DE_90, ...troca };
      const log = jest.spyOn(console, "error").mockImplementation(() => {});
      const { cookies } = await entrar();

      const resposta = await chamar(rotaDaAssinatura, {
        metodo: "POST",
        cookies,
      });

      expect(resposta.status).toBe(503);
      expect(resposta.corpo.erro).not.toMatch(/price_|STRIPE/);
      expect(log.mock.calls.join(" ")).toMatch(/price_mensal_de_teste/);
      expect(criacoes()).toHaveLength(0);
    },
  );

  test("quem já assinou e cancelou volta como o mesmo cliente", async () => {
    const { cookies } = await entrar();
    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(await idDaEmpresa(), "canceled"),
      ),
    );

    await chamar(rotaDaAssinatura, { metodo: "POST", cookies });

    expect(criacoes()[0].campos.get("customer")).toBe("cus_1");
  });

  test("sem as chaves do Stripe, 503 com texto neutro e o detalhe no log", async () => {
    delete process.env.STRIPE_SECRET_KEY;
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const { cookies } = await entrar();

    const resposta = await chamar(rotaDaAssinatura, {
      metodo: "POST",
      cookies,
    });

    expect(resposta.status).toBe(503);
    expect(resposta.corpo.erro).not.toMatch(/STRIPE/);
    expect(log.mock.calls.join(" ")).toMatch(/STRIPE_SECRET_KEY/);
    expect(chamadasAoStripe).toHaveLength(0);
  });

  test("Stripe recusando, 503 sem vazar a resposta dele", async () => {
    global.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: "No such price" } }), {
        status: 400,
      }),
    );
    jest.spyOn(console, "error").mockImplementation(() => {});
    const { cookies } = await entrar();

    const resposta = await chamar(rotaDaAssinatura, {
      metodo: "POST",
      cookies,
    });

    expect(resposta.status).toBe(503);
    expect(resposta.corpo.erro).not.toMatch(/price/i);
  });
});

describe("POST /api/v1/minha-empresa/assinatura/portal", () => {
  test("sem assinatura ainda, 400", async () => {
    const { cookies } = await entrar();
    const resposta = await chamar(rotaDoPortal, { metodo: "POST", cookies });

    expect(resposta.status).toBe(400);
    expect(chamadasAoStripe).toHaveLength(0);
  });

  test("com assinatura, devolve o portal do cliente dela", async () => {
    const { cookies } = await entrar();
    await enviar(
      evento(
        "customer.subscription.created",
        assinaturaNoStripe(await idDaEmpresa(), "active"),
      ),
    );

    const resposta = await chamar(rotaDoPortal, { metodo: "POST", cookies });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo.endereco).toBe(
      "https://billing.stripe.com/p/session/test_1",
    );
    expect(chamadasAoStripe[0].url).toBe(
      "https://api.stripe.com/v1/billing_portal/sessions",
    );
    expect(chamadasAoStripe[0].campos.get("customer")).toBe("cus_1");
    expect(chamadasAoStripe[0].campos.get("return_url")).toBe(
      "https://shoyu.teste/app#acesso",
    );
  });

  test("GET não existe (405)", async () => {
    const resposta = await chamar(rotaDoPortal);

    expect(resposta.status).toBe(405);
  });
});

describe("POST /api/v1/webhooks/stripe", () => {
  test("lê o corpo cru, para conferir a assinatura", () => {
    expect(config).toEqual({ api: { bodyParser: false } });
  });

  test("checkout concluído e assinatura ativa: a empresa fica em dia", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();

    const concluido = await enviar(
      evento("checkout.session.completed", {
        client_reference_id: empresaId,
        customer: "cus_1",
        subscription: "sub_1",
      }),
    );
    expect(concluido.status).toBe(200);
    expect(await situacao(cookies)).toEqual(
      expect.objectContaining({ situacao: "incomplete", liberada: false }),
    );

    await enviar(
      evento(
        "customer.subscription.updated",
        assinaturaNoStripe(empresaId, "active", { fim: 1_792_000_000 }),
      ),
    );

    expect(await situacao(cookies)).toEqual({
      situacao: "active",
      liberada: true,
      valida_ate: new Date(1_792_000_000 * 1000).toISOString(),
    });
  });

  test("fatura atrasada (past_due) continua liberada; cancelada, não", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();

    await enviar(
      evento(
        "customer.subscription.updated",
        assinaturaNoStripe(empresaId, "past_due"),
        { criado: 1_790_000_001 },
      ),
    );
    expect((await situacao(cookies)).liberada).toBe(true);

    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(empresaId, "canceled"),
        { criado: 1_790_000_002 },
      ),
    );
    expect(await situacao(cookies)).toEqual(
      expect.objectContaining({ situacao: "canceled", liberada: false }),
    );
  });

  test("evento mais velho, que chegou atrasado, não sobrescreve o novo", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();

    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(empresaId, "canceled"),
        { criado: 1_790_000_010 },
      ),
    );
    await enviar(
      evento(
        "customer.subscription.updated",
        assinaturaNoStripe(empresaId, "active"),
        { criado: 1_790_000_005 },
      ),
    );

    expect((await situacao(cookies)).situacao).toBe("canceled");
  });

  test("o fim de uma assinatura antiga não derruba a nova em dia", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();

    await enviar(
      evento(
        "customer.subscription.created",
        assinaturaNoStripe(empresaId, "active", { id: "sub_nova" }),
        { criado: 1_790_000_020 },
      ),
    );
    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(empresaId, "canceled", { id: "sub_antiga" }),
        { criado: 1_790_000_030 },
      ),
    );

    expect((await situacao(cookies)).situacao).toBe("active");
  });

  test("o mesmo evento reenviado conta uma vez só", async () => {
    const { cookies } = await entrar();
    const empresaId = await idDaEmpresa();
    const ativo = evento(
      "customer.subscription.updated",
      assinaturaNoStripe(empresaId, "active"),
      { criado: 1_790_000_040 },
    );

    await enviar(ativo);
    await enviar(
      evento(
        "customer.subscription.deleted",
        assinaturaNoStripe(empresaId, "canceled"),
        { criado: 1_790_000_050 },
      ),
    );
    // O reenvio do primeiro, com hora nova no cabeçalho, mas o mesmo id.
    const reenvio = await enviar({ ...ativo, created: 1_790_000_060 });

    expect(reenvio.status).toBe(200);
    expect((await situacao(cookies)).situacao).toBe("canceled");
  });

  test("evento sem assinatura válida: 401 e nada muda", async () => {
    const { cookies } = await entrar();
    const corpo = evento(
      "customer.subscription.created",
      assinaturaNoStripe(await idDaEmpresa(), "active"),
    );

    expect((await enviar(corpo, { segredo: "whsec_falso" })).status).toBe(401);
    expect((await enviar(corpo, { cabecalho: "" })).status).toBe(401);
    expect(await situacao(cookies)).toBeNull();
  });

  test("sem o segredo configurado, recusa tudo", async () => {
    const { cookies } = await entrar();
    const corpo = evento(
      "customer.subscription.created",
      assinaturaNoStripe(await idDaEmpresa(), "active"),
    );
    delete process.env.STRIPE_WEBHOOK_SECRET;

    expect((await enviar(corpo, { segredo: "" })).status).toBe(401);
    expect(await situacao(cookies)).toBeNull();
  });

  test("empresa desconhecida e tipos que o Shoyu não trata: 200, sem gravar", async () => {
    await entrar();

    const desconhecida = await enviar(
      evento(
        "customer.subscription.created",
        assinaturaNoStripe(crypto.randomUUID(), "active", { id: "sub_x" }),
      ),
    );
    const outroTipo = await enviar(
      evento("invoice.paid", { id: "in_1", customer: "cus_1" }),
    );

    expect(desconhecida.status).toBe(200);
    expect(outroTipo.status).toBe(200);
    const linhas = await database.query(
      "SELECT 1 FROM assinaturas WHERE assinatura_no_stripe = 'sub_x';",
    );
    expect(linhas.rowCount).toBe(0);
  });

  test("corpo que não é JSON, com assinatura boa: 400", async () => {
    expect((await enviar("não é json")).status).toBe(400);
  });

  test("GET não existe (405)", async () => {
    const resposta = await chamar(webhook);

    expect(resposta.status).toBe(405);
  });
});
