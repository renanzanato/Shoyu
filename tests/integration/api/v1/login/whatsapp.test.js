import crypto from "node:crypto";
import { execSync } from "node:child_process";
import database from "infra/database.js";
import loginWhatsapp from "pages/api/v1/login/whatsapp.js";
import webhook, { config } from "pages/api/v1/webhooks/whatsapp.js";
import sessao from "pages/api/v1/sessao.js";
import { chamar, cookiesDe } from "tests/rota.js";

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

// Telefones só deste teste.
const TELEFONE = "+5500000000301";
const OUTRO_TELEFONE = "+5500000000302";
const SEGREDO_DO_APP = "segredo-do-app-de-teste";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [[TELEFONE, OUTRO_TELEFONE]],
  });
  await database.query({
    text: "DELETE FROM logins_whatsapp WHERE telefone = ANY($1) OR telefone IS NULL;",
    values: [[TELEFONE, OUTRO_TELEFONE]],
  });
}

beforeEach(async () => {
  process.env.WHATSAPP_NUMERO = "5511900000000";
  process.env.WHATSAPP_APP_SECRET = SEGREDO_DO_APP;
  process.env.WHATSAPP_VERIFY_TOKEN = "verificacao-de-teste";
  await limpar();
});

afterEach(() => {
  delete process.env.WHATSAPP_NUMERO;
  delete process.env.WHATSAPP_APP_SECRET;
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  jest.restoreAllMocks();
});

afterAll(limpar);

function iniciar() {
  return chamar(loginWhatsapp, { metodo: "POST" });
}

function conferir(cookies) {
  return chamar(loginWhatsapp, { cookies });
}

// A Meta avisando que chegou uma mensagem no número do Shoyu.
function mensagemRecebida(telefone, texto, { segredo = SEGREDO_DO_APP } = {}) {
  const corpo = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              messages: [
                {
                  from: telefone.replace("+", ""),
                  id: "wamid.teste",
                  type: "text",
                  text: { body: texto },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const assinatura =
    "sha256=" +
    crypto.createHmac("sha256", segredo).update(corpo).digest("hex");

  return chamar(webhook, {
    metodo: "POST",
    corpoBruto: corpo,
    headers: { "x-hub-signature-256": assinatura },
  });
}

test("o webhook lê o corpo sozinho, para conferir a assinatura", () => {
  expect(config.api.bodyParser).toBe(false);
});

test("login completo: código, mensagem no WhatsApp e a página entra", async () => {
  const inicio = await iniciar();

  expect(inicio.status).toBe(201);
  expect(inicio.corpo.codigo).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ2-9]{6}$/);
  expect(inicio.corpo.link).toMatch(/^https:\/\/wa\.me\/5511900000000\?text=/);
  expect(decodeURIComponent(inicio.corpo.link)).toContain(inicio.corpo.codigo);
  expect(inicio.corpo.numero).toBe("+55 11 90000-0000");
  // O segredo que prende o login a este navegador vai só no cookie.
  expect(inicio.cookies.shoyu_login_whatsapp.texto).toMatch(/HttpOnly/);
  expect(inicio.cookies.shoyu_login_whatsapp.maxAge).toBe(600);
  expect(JSON.stringify(inicio.corpo)).not.toContain(
    inicio.cookies.shoyu_login_whatsapp.valor,
  );

  const antes = await conferir(cookiesDe(inicio));
  expect(antes.status).toBe(202);
  expect(antes.corpo).toEqual({ estado: "aguardando" });

  const recebida = await mensagemRecebida(
    TELEFONE,
    `Quero entrar no Shoyu. Código: ${inicio.corpo.codigo.toLowerCase()}`,
  );
  expect(recebida.status).toBe(200);

  const depois = await conferir(cookiesDe(inicio));
  expect(depois.status).toBe(200);
  expect(depois.corpo.usuario).toMatchObject({
    telefone: TELEFONE,
    nome: null,
    email: null,
  });
  expect(depois.cookies.shoyu_sessao.texto).toMatch(/HttpOnly/);
  expect(depois.cookies.shoyu_sessao.maxAge).toBe(30 * 24 * 60 * 60);
  // O cookie do login acabou de ser usado: some.
  expect(depois.cookies.shoyu_login_whatsapp.maxAge).toBe(0);

  const atual = await chamar(sessao, { cookies: cookiesDe(inicio, depois) });
  expect(atual.corpo.usuario.telefone).toBe(TELEFONE);

  // O mesmo segredo não entra de novo.
  const repetido = await conferir(cookiesDe(inicio));
  expect(repetido.status).toBe(410);
});

test("o mesmo telefone entra sempre na mesma conta", async () => {
  async function entrar() {
    const inicio = await iniciar();
    await mensagemRecebida(TELEFONE, inicio.corpo.codigo);
    return (await conferir(cookiesDe(inicio))).corpo.usuario;
  }

  const primeira = await entrar();
  const segunda = await entrar();

  expect(segunda.id).toBe(primeira.id);
});

test("o código vale uma vez só: quem manda depois não troca o telefone", async () => {
  const inicio = await iniciar();

  await mensagemRecebida(TELEFONE, inicio.corpo.codigo);
  await mensagemRecebida(OUTRO_TELEFONE, inicio.corpo.codigo);

  const depois = await conferir(cookiesDe(inicio));
  expect(depois.corpo.usuario.telefone).toBe(TELEFONE);
});

test("código vencido não entra", async () => {
  const inicio = await iniciar();

  await database.query({
    text: "UPDATE logins_whatsapp SET expira_em = now() - interval '1 second' WHERE codigo = $1;",
    values: [inicio.corpo.codigo],
  });
  await mensagemRecebida(TELEFONE, inicio.corpo.codigo);

  const depois = await conferir(cookiesDe(inicio));
  expect(depois.status).toBe(410);
  expect(depois.corpo.estado).toBe("expirado");
  expect(depois.cookies.shoyu_sessao).toBeUndefined();
});

test("sem o cookie do navegador que pediu, ninguém entra com o código", async () => {
  const inicio = await iniciar();
  await mensagemRecebida(TELEFONE, inicio.corpo.codigo);

  const semCookie = await conferir({});
  expect(semCookie.status).toBe(410);

  const outroNavegador = await conferir({ shoyu_login_whatsapp: "inventado" });
  expect(outroNavegador.status).toBe(410);
  expect(outroNavegador.cookies.shoyu_sessao).toBeUndefined();
});

test("webhook com assinatura errada: 401 e nada confirmado", async () => {
  const inicio = await iniciar();

  const recebida = await mensagemRecebida(TELEFONE, inicio.corpo.codigo, {
    segredo: "segredo-de-quem-tenta-forjar",
  });
  expect(recebida.status).toBe(401);

  const depois = await conferir(cookiesDe(inicio));
  expect(depois.status).toBe(202);
});

test("mensagem sem código: 200 (a Meta não tenta de novo) e nada muda", async () => {
  const recebida = await mensagemRecebida(TELEFONE, "Bom dia, tudo bem?");

  expect(recebida.status).toBe(200);
});

describe("verificação do webhook pela Meta", () => {
  test("token certo: devolve o desafio", async () => {
    const resposta = await chamar(webhook, {
      query: {
        "hub.mode": "subscribe",
        "hub.verify_token": "verificacao-de-teste",
        "hub.challenge": "1158201444",
      },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.texto).toBe("1158201444");
  });

  test("token errado: 403", async () => {
    const resposta = await chamar(webhook, {
      query: {
        "hub.mode": "subscribe",
        "hub.verify_token": "chute",
        "hub.challenge": "1158201444",
      },
    });

    expect(resposta.status).toBe(403);
  });
});

test("WhatsApp não configurado: 503 ao iniciar", async () => {
  delete process.env.WHATSAPP_APP_SECRET;

  const resposta = await iniciar();

  expect(resposta.status).toBe(503);
});

test("outros métodos: 405", async () => {
  const resposta = await chamar(loginWhatsapp, { metodo: "DELETE" });

  expect(resposta.status).toBe(405);
});
