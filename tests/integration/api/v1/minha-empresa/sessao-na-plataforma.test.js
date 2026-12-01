import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import cron from "pages/api/v1/cron/index.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import { criarPlataformaSimulada } from "tests/integration/plataforma-simulada.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// A Sessão na plataforma (issue #96, ADR 0003), num Chromium de verdade
// contra um gov.br e um Compras.gov.br de mentira
// (tests/integration/plataforma-simulada.js). CPF e senha são de mentira:
// credencial de verdade nunca entra em teste.
jest.setTimeout(60_000);

const CNPJ = "26546841000192";
const OUTRO_CNPJ = "11222333000181";
const TELEFONE = "+5500000000961";

let plataforma;
let pastaDosPerfis;
let logs;

const AMBIENTE = [
  "COFRE_CHAVE",
  "NAVEGADOR_PROVEDOR",
  "NAVEGADOR_PERFIS_DIR",
  "COMPRAS_GOV_ENTRADA",
  "GOVBR_SSO_URL",
];
const ambienteOriginal = Object.fromEntries(
  AMBIENTE.map((nome) => [nome, process.env[nome]]),
);

async function limpar() {
  await database.query({
    text: "DELETE FROM sessoes_na_plataforma WHERE usuario_id IN (SELECT id FROM usuarios WHERE telefone = $1);",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

beforeEach(async () => {
  plataforma = await criarPlataformaSimulada();
  plataforma.estado.cnpjs = [CNPJ];
  pastaDosPerfis = fs.mkdtempSync(path.join(os.tmpdir(), "perfis-teste-"));
  process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");
  process.env.NAVEGADOR_PROVEDOR = "local";
  process.env.NAVEGADOR_PERFIS_DIR = pastaDosPerfis;
  process.env.COMPRAS_GOV_ENTRADA = plataforma.entrada;
  process.env.GOVBR_SSO_URL = plataforma.govbr;

  // Tudo o que o servidor escreveria no log, para conferir que a
  // credencial nunca aparece.
  logs = [];
  for (const nivel of ["log", "info", "warn", "error"]) {
    jest
      .spyOn(console, nivel)
      .mockImplementation((...partes) => logs.push(partes.join(" ")));
  }

  await limpar();
});

afterEach(async () => {
  // Desliga o navegador que um teste deixou esperando a pessoa.
  const ligadas = await database.query(
    "SELECT navegador_id FROM sessoes_na_plataforma WHERE navegador_id IS NOT NULL;",
  );
  const navegador = require("infra/navegador.js");
  for (const { navegador_id } of ligadas.rows) {
    await navegador.encerrar(navegador_id);
  }

  jest.restoreAllMocks();
  await limpar();
  await plataforma.fechar();
  fs.rmSync(pastaDosPerfis, { recursive: true, force: true });
});

afterAll(() => {
  for (const [nome, valor] of Object.entries(ambienteOriginal)) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
});

async function entrarNoShoyu({ guardarCredencial = true } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);
  const cookies = { shoyu_sessao: token };

  await empresaModel.salvar(await empresaDaReceita(ativa));
  await empresaDoUsuario.confirmar(conta.id, CNPJ);

  if (guardarCredencial) await guardar(cookies);

  return { conta, cookies };
}

function guardar(cookies, troca = {}) {
  return chamar(credencial, {
    metodo: "PUT",
    cookies,
    body: {
      tipo: "govbr",
      cpf: plataforma.estado.cpf,
      senha: plataforma.estado.senha,
      aviso_aceito: true,
      ...troca,
    },
  });
}

function entrar(cookies, body = {}) {
  return chamar(sessaoNaPlataforma, { metodo: "POST", cookies, body });
}

// Chama de novo enquanto o navegador espera, como o painel faz.
async function esperarSair(cookies, estado) {
  for (let vez = 0; vez < 40; vez++) {
    const resposta = await entrar(cookies);

    if (resposta.corpo.sessao?.estado !== estado) return resposta;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`A sessão não saiu de ${estado}.`);
}

function perfis() {
  return fs.readdirSync(pastaDosPerfis);
}

async function linha() {
  const resultado = await database.query(
    "SELECT * FROM sessoes_na_plataforma ORDER BY criada_em DESC LIMIT 1;",
  );

  return resultado.rows[0] ?? null;
}

async function primeiraEntrada(cookies) {
  const esperando = await entrar(cookies);
  expect(esperando.corpo.sessao.estado).toBe("aguardando_aprovacao");
  plataforma.aprovar();

  return esperarSair(cookies, "aguardando_aprovacao");
}

describe("antes de entrar", () => {
  test("sem entrar no Shoyu, nada feito", async () => {
    expect((await chamar(sessaoNaPlataforma)).status).toBe(401);
  });

  test("sem credencial no cofre, não entra", async () => {
    const { cookies } = await entrarNoShoyu({ guardarCredencial: false });

    const resposta = await entrar(cookies);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toMatch(/credencial/i);
    expect(perfis()).toEqual([]);
  });

  test("sem navegador configurado, responde 503 com texto neutro", async () => {
    const { cookies } = await entrarNoShoyu();
    delete process.env.NAVEGADOR_PROVEDOR;

    const resposta = await entrar(cookies);

    expect(resposta.status).toBe(503);
    expect(resposta.corpo.erro).not.toMatch(/NAVEGADOR_PROVEDOR/);
  });

  test("antes da primeira entrada, a sessão vem vazia", async () => {
    const { cookies } = await entrarNoShoyu();

    const resposta = await chamar(sessaoNaPlataforma, { cookies });

    expect(resposta.corpo).toEqual({ sessao: null });
  });
});

describe("primeira entrada", () => {
  test("espera a aprovação no app gov.br e entra como a empresa", async () => {
    const { cookies } = await entrarNoShoyu();

    const entrou = await primeiraEntrada(cookies);

    expect(entrou.corpo.sessao).toEqual({
      estado: "pronta",
      motivo: null,
      pronta_em: expect.any(String),
      atualizada_em: expect.any(String),
    });
    // Marcou "não pedir de novo neste navegador": dispositivo confiável.
    expect(plataforma.estado.dispositivosConfiaveis).toBe(1);
    // Entrou e desligou o navegador: o perfil fica salvo.
    expect((await linha()).navegador_id).toBeNull();
    expect(perfis()).toHaveLength(1);
  });

  test("com o código do app gov.br, digitado pela pessoa", async () => {
    plataforma.estado.segundoFator = "codigo";
    const { cookies } = await entrarNoShoyu();

    const pedindo = await entrar(cookies);
    expect(pedindo.corpo.sessao.estado).toBe("aguardando_codigo");

    const entrou = await entrar(cookies, { codigo: plataforma.estado.codigo });

    expect(entrou.corpo.sessao.estado).toBe("pronta");
    expect(plataforma.estado.dispositivosConfiaveis).toBe(1);
  });

  test("código recusado: para, sem tentar de novo", async () => {
    plataforma.estado.segundoFator = "codigo";
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);

    const recusado = await entrar(cookies, { codigo: "000000" });

    expect(recusado.corpo.sessao.estado).toBe("parou");
    expect(recusado.corpo.sessao.motivo).toMatch(/código/);
    expect(
      plataforma.estado.preenchimentos.filter((p) => p === "codigo"),
    ).toHaveLength(1);
  });

  test("código só quando o gov.br pede, e com 6 números", async () => {
    const { cookies } = await entrarNoShoyu();

    expect((await entrar(cookies, { codigo: "12" })).status).toBe(400);
    expect((await entrar(cookies, { codigo: "123456" })).status).toBe(400);
  });

  test("senha recusada: para e pede para conferir a credencial", async () => {
    const { cookies } = await entrarNoShoyu();
    plataforma.estado.senha = "outra-senha";

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/CPF ou a senha/);
    // Tentou uma vez só.
    expect(
      plataforma.estado.preenchimentos.filter((p) => p === "senha"),
    ).toHaveLength(1);
  });

  test("captcha: para e não contorna", async () => {
    plataforma.estado.captcha = true;
    const { cookies } = await entrarNoShoyu();

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/anti-robô/);
    expect(plataforma.estado.preenchimentos).toEqual([]);
  });

  test("o CPF representa várias empresas: escolhe a do Usuário", async () => {
    plataforma.estado.cnpjs = [OUTRO_CNPJ, CNPJ];
    const { cookies } = await entrarNoShoyu();

    const entrou = await primeiraEntrada(cookies);

    expect(entrou.corpo.sessao.estado).toBe("pronta");
  });

  test("o CPF não representa a empresa: para, sem entrar como outra", async () => {
    plataforma.estado.cnpjs = [OUTRO_CNPJ];
    const { cookies } = await entrarNoShoyu();

    const parou = await primeiraEntrada(cookies);

    expect(parou.corpo.sessao.estado).toBe("parou");
    expect(parou.corpo.sessao.motivo).toMatch(/não como a sua empresa/);
  });

  test("a espera pela aprovação acaba no tempo", async () => {
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);
    await database.query(
      "UPDATE sessoes_na_plataforma SET ligado_em = now() - interval '10 minutes';",
    );

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("parou");
    expect(resposta.corpo.sessao.motivo).toMatch(/passou do tempo/);
    expect((await linha()).navegador_id).toBeNull();
  });
});

describe("depois da primeira entrada", () => {
  test("com o login caído, entra de novo sozinho, sem o celular", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    plataforma.derrubarSessoes();

    const resposta = await entrar(cookies);

    expect(resposta.corpo.sessao.estado).toBe("pronta");
    expect(plataforma.estado.pedidosDeSegundoFator).toBe(1);
  });
});

describe("revogar", () => {
  test("apagar a credencial apaga o perfil do navegador na hora", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    expect(perfis()).toHaveLength(1);

    await chamar(credencial, { metodo: "DELETE", cookies });

    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
    expect((await chamar(sessaoNaPlataforma, { cookies })).corpo.sessao).toBe(
      null,
    );
  });

  test("apagar no meio da espera desliga o navegador", async () => {
    const { cookies } = await entrarNoShoyu();
    await entrar(cookies);

    await chamar(credencial, { metodo: "DELETE", cookies });

    expect(await linha()).toBeNull();
    expect(perfis()).toEqual([]);
  });

  test("trocar a credencial começa de novo, com o celular", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);

    await guardar(cookies);

    expect(perfis()).toEqual([]);
    const esperando = await entrar(cookies);
    expect(esperando.corpo.sessao.estado).toBe("aguardando_aprovacao");
    expect(plataforma.estado.pedidosDeSegundoFator).toBe(2);
  });

  test("deixar de acompanhar a empresa apaga o perfil", async () => {
    const { conta, cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);

    await empresaDoUsuario.sair(conta.id);

    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
  });

  test("com o provedor fora do ar, a revogação fica para o cron", async () => {
    const { cookies } = await entrarNoShoyu();
    await primeiraEntrada(cookies);
    const navegador = require("infra/navegador.js");
    jest
      .spyOn(navegador, "apagarPerfil")
      .mockRejectedValueOnce(new navegador.ErroDoNavegador("fora do ar"));

    await chamar(credencial, { metodo: "DELETE", cookies });

    // A credencial saiu; o perfil espera, revogado.
    expect((await chamar(credencial, { cookies })).corpo.credencial).toBeNull();
    expect((await linha()).estado).toBe("revogada");
    expect((await chamar(sessaoNaPlataforma, { cookies })).corpo.sessao).toBe(
      null,
    );

    process.env.CRON_SECRET = "segredo-do-teste-96";
    const rodada = await chamar(cron, {
      query: { modo: "perfis" },
      headers: { authorization: "Bearer segredo-do-teste-96" },
    });
    delete process.env.CRON_SECRET;

    expect(rodada.status).toBe(200);
    expect(rodada.corpo).toMatchObject({ modo: "perfis", apagados: 1 });
    expect(perfis()).toEqual([]);
    expect(await linha()).toBeNull();
  });
});

test("a credencial nunca aparece no log, nas respostas ou na tabela da sessão", async () => {
  const { cpf, senha } = plataforma.estado;
  plataforma.estado.segundoFator = "codigo";
  const { cookies } = await entrarNoShoyu();

  const respostas = [
    await entrar(cookies),
    await entrar(cookies, { codigo: plataforma.estado.codigo }),
    await chamar(sessaoNaPlataforma, { cookies }),
  ];
  plataforma.estado.senha = "outra-senha";
  plataforma.derrubarSessoes();
  respostas.push(await entrar(cookies));

  const tabela = await database.query(
    "SELECT row_to_json(s)::text AS texto FROM sessoes_na_plataforma s;",
  );
  const tudo = [
    ...logs,
    ...respostas.map((resposta) => JSON.stringify(resposta.corpo)),
    ...tabela.rows.map((linhaDaTabela) => linhaDaTabela.texto),
  ].join("\n");

  expect(tudo).not.toContain(cpf);
  expect(tudo).not.toContain(senha);
  expect(tudo).not.toContain(plataforma.estado.codigo);
});
