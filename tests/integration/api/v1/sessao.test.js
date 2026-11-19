import { execSync } from "node:child_process";
import database from "infra/database.js";
import sessaoModel from "models/sessao.js";
import usuario from "models/usuario.js";
import sessao from "pages/api/v1/sessao.js";
import { chamar } from "tests/rota.js";

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const TELEFONE = "+5500000000401";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar() {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessaoModel.criar(conta.id);

  return { conta, cookies: { shoyu_sessao: token } };
}

test("sem sessão: usuário null (não é erro, só ninguém entrou)", async () => {
  const resposta = await chamar(sessao);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ usuario: null });
});

test("com sessão: quem entrou, e a sessão é renovada por mais 30 dias", async () => {
  const { conta, cookies } = await entrar();
  await database.query({
    text: "UPDATE sessoes SET expira_em = now() + interval '2 days' WHERE usuario_id = $1;",
    values: [conta.id],
  });

  const resposta = await chamar(sessao, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.usuario).toEqual({
    id: conta.id,
    nome: null,
    email: null,
    telefone: TELEFONE,
  });
  expect(resposta.cookies.shoyu_sessao.maxAge).toBe(30 * 24 * 60 * 60);

  const expira = await database.query({
    text: "SELECT expira_em > now() + interval '29 days' AS renovada FROM sessoes WHERE usuario_id = $1;",
    values: [conta.id],
  });
  expect(expira.rows[0].renovada).toBe(true);
});

test("sessão vencida: ninguém, e o cookie é apagado", async () => {
  const { conta, cookies } = await entrar();
  await database.query({
    text: "UPDATE sessoes SET expira_em = now() - interval '1 second' WHERE usuario_id = $1;",
    values: [conta.id],
  });

  const resposta = await chamar(sessao, { cookies });

  expect(resposta.corpo).toEqual({ usuario: null });
  expect(resposta.cookies.shoyu_sessao.maxAge).toBe(0);
});

test("token inventado: ninguém", async () => {
  const resposta = await chamar(sessao, {
    cookies: { shoyu_sessao: "inventado" },
  });

  expect(resposta.corpo).toEqual({ usuario: null });
});

test("o banco guarda só o hash do token", async () => {
  const { conta, cookies } = await entrar();

  const guardado = await database.query({
    text: "SELECT token_hash FROM sessoes WHERE usuario_id = $1;",
    values: [conta.id],
  });

  expect(guardado.rows[0].token_hash).not.toBe(cookies.shoyu_sessao);
  expect(guardado.rows[0].token_hash).not.toContain(cookies.shoyu_sessao);
});

test("sair: apaga a sessão no banco e o cookie", async () => {
  const { cookies } = await entrar();

  const saida = await chamar(sessao, { metodo: "DELETE", cookies });
  expect(saida.status).toBe(200);
  expect(saida.cookies.shoyu_sessao.maxAge).toBe(0);

  const depois = await chamar(sessao, { cookies });
  expect(depois.corpo).toEqual({ usuario: null });
});

test("outros métodos: 405", async () => {
  const resposta = await chamar(sessao, { metodo: "POST" });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("GET, DELETE");
});
