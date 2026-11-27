const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { Client } = require("pg");
const {
  CABECALHO_BANCO_DE_TESTE,
  resolverAmbienteDeTeste,
  validarNomeDoBancoDeTeste,
} = require("../../../infra/ambiente-de-teste.js");
const { urlDeTeste } = require("../../ambiente.js");
const {
  apagarBancoDeTeste,
  migrarBancoDeTeste,
} = require("../../../infra/banco-de-teste.js");

const SCRIPT_BANCO = path.join(
  process.cwd(),
  "infra/scripts/banco-de-teste.js",
);
const BANCO_ISOLADO = validarNomeDoBancoDeTeste(
  `${process.env.POSTGRES_DB}_isolado`,
);

function urlNoBanco(banco) {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${banco}`;
  return url.toString();
}

async function noBanco(banco, sql, valores = []) {
  const cliente = new Client({
    host: process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT),
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: banco,
  });

  try {
    await cliente.connect();
    return await cliente.query(sql, valores);
  } finally {
    await cliente.end();
  }
}

function rodarScript(subcomando, envExtra = {}) {
  const env = { ...process.env };
  delete env.POSTGRES_DB_TESTE;
  delete env.POSTGRES_DB;
  delete env.DATABASE_URL;
  Object.assign(env, envExtra);

  try {
    const stdout = execFileSync(process.execPath, [SCRIPT_BANCO, subcomando], {
      encoding: "utf8",
      stdio: "pipe",
      env,
    });
    return { status: 0, stdout, stderr: "" };
  } catch (erro) {
    return {
      status: erro.status ?? 1,
      stdout: erro.stdout?.toString() ?? "",
      stderr: erro.stderr?.toString() ?? "",
    };
  }
}

afterAll(async () => {
  await apagarBancoDeTeste(BANCO_ISOLADO);
});

test("a suíte roda em banco separado do desenvolvimento e o servidor confirma o mesmo banco", async () => {
  const bancoDev = resolverAmbienteDeTeste().bancoDeDesenvolvimento || "shoyu";

  expect(process.env.POSTGRES_DB).not.toBe(bancoDev);
  expect(new URL(process.env.DATABASE_URL).pathname).toBe(
    `/${process.env.POSTGRES_DB}`,
  );

  const resposta = await fetch(`${urlDeTeste()}/api/v1/status`);
  expect(resposta.status).toBe(200);
  expect(resposta.headers.get(CABECALHO_BANCO_DE_TESTE)).toBe(
    process.env.POSTGRES_DB,
  );
});

test("cria, migra e limpa um banco paralelo isolado sem apagar pgmigrations", async () => {
  await apagarBancoDeTeste(BANCO_ISOLADO);

  await migrarBancoDeTeste({
    env: {
      ...process.env,
      POSTGRES_DB_TESTE: BANCO_ISOLADO,
      DATABASE_URL: urlNoBanco(BANCO_ISOLADO),
    },
  });

  await noBanco(
    BANCO_ISOLADO,
    `
      INSERT INTO editais (numero_controle_pncp, dados_pncp)
      VALUES ('teste-isolado-1', '{}');
    `,
  );

  const antesDeLimpar = await noBanco(
    BANCO_ISOLADO,
    "SELECT count(*)::int AS total FROM editais;",
  );
  expect(antesDeLimpar.rows[0].total).toBe(1);

  const resultadoLimpeza = rodarScript("limpar", {
    POSTGRES_DB_TESTE: BANCO_ISOLADO,
  });
  expect(resultadoLimpeza.status).toBe(0);

  const depoisDeLimpar = await noBanco(
    BANCO_ISOLADO,
    "SELECT count(*)::int AS total FROM editais;",
  );
  const migracoes = await noBanco(
    BANCO_ISOLADO,
    "SELECT count(*)::int AS total FROM pgmigrations;",
  );

  expect(depoisDeLimpar.rows[0].total).toBe(0);
  expect(migracoes.rows[0].total).toBeGreaterThan(0);
}, 30000);

describe("trava explícita na CLI contra alteração do banco de desenvolvimento", () => {
  const bancoDev = resolverAmbienteDeTeste().bancoDeDesenvolvimento || "shoyu";

  test.each(["preparar", "migrar", "limpar", "apagar"])(
    "%s recusa POSTGRES_DB, POSTGRES_DB_TESTE e DATABASE_URL do desenvolvimento",
    (subcomando) => {
      for (const envInseguro of [
        { POSTGRES_DB: bancoDev },
        { POSTGRES_DB_TESTE: bancoDev },
        { DATABASE_URL: urlNoBanco(bancoDev) },
      ]) {
        const resultado = rodarScript(subcomando, envInseguro);
        expect(resultado.status).not.toBe(0);
        expect(resultado.stderr).toMatch(/Operação bloqueada/);
      }
    },
  );
});
