import crypto from "node:crypto";
import { execSync } from "node:child_process";
import database from "infra/database.js";
import iniciarGoogle from "pages/api/v1/login/google/index.js";
import callback from "pages/api/v1/login/google/callback.js";
import sessao from "pages/api/v1/sessao.js";
import { chamar, cookiesDe } from "tests/rota.js";

// Precisa do banco no ar (npm run services:up). O Google é simulado.
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const CLIENT_ID = "cliente-de-teste.apps.googleusercontent.com";
const GOOGLE_ID = "teste-login-google-1";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE google_id = $1;",
    values: [GOOGLE_ID],
  });
}

beforeEach(async () => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = "segredo-de-teste";
  process.env.SHOYU_URL = "https://shoyu.exemplo.com.br";
  await limpar();
});

afterEach(() => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.SHOYU_URL;
  jest.restoreAllMocks();
});

afterAll(limpar);

function base64url(objeto) {
  return Buffer.from(JSON.stringify(objeto)).toString("base64url");
}

// O Google trocando o código por um id_token com o nonce que o Shoyu pediu.
function simularGoogle(dados = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async (url, opcoes) => {
    const corpo = new URLSearchParams(opcoes.body);
    const nonce = simularGoogle.nonce;

    simularGoogle.verificador = corpo.get("code_verifier");

    const idToken = [
      base64url({ alg: "RS256" }),
      base64url({
        iss: "https://accounts.google.com",
        aud: CLIENT_ID,
        sub: GOOGLE_ID,
        email: "maria@exemplo.com.br",
        email_verified: true,
        name: "Maria Souza",
        nonce,
        exp: Math.floor(Date.now() / 1000) + 300,
        ...dados,
      }),
      "assinatura",
    ].join(".");

    return new Response(JSON.stringify({ id_token: idToken }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

async function irAoGoogle(query = {}) {
  const inicio = await chamar(iniciarGoogle, { query });
  const url = new URL(inicio.redirecionamento);

  simularGoogle.nonce = url.searchParams.get("nonce");

  return { inicio, url };
}

test("manda para o Google com state, PKCE e nonce guardados no cookie", async () => {
  const { inicio, url } = await irAoGoogle();

  expect(inicio.status).toBe(302);
  expect(url.hostname).toBe("accounts.google.com");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  expect(inicio.cookies.shoyu_login_google.texto).toMatch(/HttpOnly/);
  expect(inicio.cookies.shoyu_login_google.maxAge).toBe(600);
  // O verificador do PKCE não sai do servidor pela URL.
  expect(inicio.redirecionamento).not.toContain(
    inicio.cookies.shoyu_login_google.valor.split(".")[1],
  );
});

test("volta do Google: cria o usuário, abre a sessão e vai para a página inicial", async () => {
  const { inicio, url } = await irAoGoogle();
  simularGoogle();

  const volta = await chamar(callback, {
    query: { state: url.searchParams.get("state"), code: "codigo-do-google" },
    cookies: cookiesDe(inicio),
  });

  expect(volta.status).toBe(302);
  expect(volta.redirecionamento).toBe("/");
  expect(volta.cookies.shoyu_login_google.maxAge).toBe(0);
  expect(volta.cookies.shoyu_sessao.maxAge).toBe(30 * 24 * 60 * 60);

  // O PKCE fecha: o desafio mandado ao Google é o hash do verificador.
  const desafio = crypto
    .createHash("sha256")
    .update(simularGoogle.verificador)
    .digest("base64url");
  expect(url.searchParams.get("code_challenge")).toBe(desafio);

  const atual = await chamar(sessao, { cookies: cookiesDe(inicio, volta) });
  expect(atual.corpo.usuario).toMatchObject({
    nome: "Maria Souza",
    email: "maria@exemplo.com.br",
    telefone: null,
  });
});

test("entrar de novo atualiza nome e e-mail na mesma conta", async () => {
  async function entrar(dados) {
    const { inicio, url } = await irAoGoogle();
    simularGoogle(dados);
    const volta = await chamar(callback, {
      query: { state: url.searchParams.get("state"), code: "c" },
      cookies: cookiesDe(inicio),
    });
    return (await chamar(sessao, { cookies: cookiesDe(inicio, volta) })).corpo
      .usuario;
  }

  const primeira = await entrar();
  const segunda = await entrar({ name: "Maria S. Souza" });

  expect(segunda.id).toBe(primeira.id);
  expect(segunda.nome).toBe("Maria S. Souza");
});

test.each([
  ["state diferente (outro site tentando logar você)", { state: "forjado" }],
  ["sem o cookie do início", { semCookie: true }],
  ["a pessoa cancelou no Google", { error: "access_denied" }],
])("%s: volta para /entrar com erro e sem sessão", async (_, caso) => {
  const { inicio, url } = await irAoGoogle();
  simularGoogle();

  const volta = await chamar(callback, {
    query: {
      state: caso.state ?? url.searchParams.get("state"),
      code: caso.error ? undefined : "c",
      error: caso.error,
    },
    cookies: caso.semCookie ? {} : cookiesDe(inicio),
  });

  expect(volta.status).toBe(302);
  expect(volta.redirecionamento).toBe("/entrar?erro=google");
  expect(volta.cookies.shoyu_sessao).toBeUndefined();
});

test("token do Google recusado (nonce de outro login): erro e sem sessão", async () => {
  const { inicio, url } = await irAoGoogle();
  simularGoogle({ nonce: "nonce-de-outro-login" });
  jest.spyOn(console, "error").mockImplementation(() => {});

  const volta = await chamar(callback, {
    query: { state: url.searchParams.get("state"), code: "c" },
    cookies: cookiesDe(inicio),
  });

  expect(volta.redirecionamento).toBe("/entrar?erro=google");
  expect(volta.cookies.shoyu_sessao).toBeUndefined();
});

test("Google não configurado: volta para /entrar com erro", async () => {
  delete process.env.GOOGLE_CLIENT_SECRET;

  const inicio = await chamar(iniciarGoogle);

  expect(inicio.redirecionamento).toBe("/entrar?erro=google");
});

test("com destino: depois de entrar, vai para ele", async () => {
  const { inicio, url } = await irAoGoogle({ destino: "/prototipo/app" });
  simularGoogle();

  const volta = await chamar(callback, {
    query: { state: url.searchParams.get("state"), code: "c" },
    cookies: cookiesDe(inicio),
  });

  expect(volta.redirecionamento).toBe("/prototipo/app");
  expect(volta.cookies.shoyu_sessao.maxAge).toBe(30 * 24 * 60 * 60);
});

test.each(["https://outro.site/roubo", "//outro.site", "/\\outro.site"])(
  "destino de fora do Shoyu (%s) vira a página inicial",
  async (destino) => {
    const { inicio, url } = await irAoGoogle({ destino });
    simularGoogle();

    const volta = await chamar(callback, {
      query: { state: url.searchParams.get("state"), code: "c" },
      cookies: cookiesDe(inicio),
    });

    expect(volta.redirecionamento).toBe("/");
  },
);

test("login começado no protótipo que falha volta para a tela de entrar do protótipo", async () => {
  const { inicio } = await irAoGoogle({ destino: "/prototipo/app" });

  const volta = await chamar(callback, {
    query: { error: "access_denied" },
    cookies: cookiesDe(inicio),
  });

  expect(volta.redirecionamento).toBe("/prototipo/entrar?erro=google");
  expect(volta.cookies.shoyu_sessao).toBeUndefined();
});
