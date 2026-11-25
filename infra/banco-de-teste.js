const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const {
  BANCO_ADMINISTRATIVO,
  ErroAmbienteDeTeste,
  resolverAmbienteDeTeste,
  validarNomeDoBancoDeTeste,
} = require("./ambiente-de-teste.js");

const IDENTIFICADOR_SEGURO = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function criarClientePadrao(config) {
  return new Client(config);
}

async function comCliente(ambiente, database, opcoes, tarefa) {
  const criarCliente = opcoes.criarCliente || criarClientePadrao;
  const cliente = criarCliente({
    host: ambiente.env.POSTGRES_HOST,
    port: Number(ambiente.env.POSTGRES_PORT),
    user: ambiente.env.POSTGRES_USER,
    password: ambiente.env.POSTGRES_PASSWORD,
    database,
  });

  try {
    await cliente.connect();
    return await tarefa(cliente);
  } finally {
    await cliente.end();
  }
}

function executarMigracaoPadrao({ env, databaseUrl }) {
  const binario = require.resolve("node-pg-migrate/bin/node-pg-migrate");

  return execFileSync(
    process.execPath,
    [binario, "-m", "infra/migrations", "up"],
    {
      encoding: "utf8",
      stdio: "pipe",
      env: {
        ...process.env,
        ...env,
        DATABASE_URL: databaseUrl,
      },
    },
  );
}

function resolverSeguro(opcoes = {}) {
  const ambiente = resolverAmbienteDeTeste(opcoes);
  validarNomeDoBancoDeTeste(ambiente.bancoDeTeste, {
    bancosProtegidos: ambiente.bancosProtegidos,
  });
  return ambiente;
}

async function garantirBancoDeTeste(opcoes = {}) {
  const ambiente = resolverSeguro(opcoes);
  const banco = ambiente.bancoDeTeste;

  return comCliente(ambiente, BANCO_ADMINISTRATIVO, opcoes, async (cliente) => {
    const existente = await cliente.query(
      "SELECT 1 FROM pg_database WHERE datname = $1;",
      [banco],
    );

    if (existente.rowCount > 0) {
      return { banco, criado: false };
    }

    try {
      await cliente.query(`CREATE DATABASE "${banco}";`);
      return { banco, criado: true };
    } catch (erro) {
      if (erro?.code === "42P04" || erro?.code === "23505") {
        return { banco, criado: false };
      }
      throw erro;
    }
  });
}

async function migrarBancoDeTeste(opcoes = {}) {
  const ambiente = resolverSeguro(opcoes);
  await garantirBancoDeTeste(opcoes);

  const executarMigracao = opcoes.executarMigracao || executarMigracaoPadrao;
  const saida = executarMigracao({
    banco: ambiente.bancoDeTeste,
    databaseUrl: ambiente.databaseUrl,
    env: ambiente.env,
  });

  return { banco: ambiente.bancoDeTeste, saida };
}

async function limparBancoDeTeste(opcoes = {}) {
  const ambiente = resolverSeguro(opcoes);
  const bancoEsperado = ambiente.bancoDeTeste;

  return comCliente(ambiente, bancoEsperado, opcoes, async (cliente) => {
    const atual = await cliente.query("SELECT current_database() AS banco;");
    const bancoAtual = atual.rows?.[0]?.banco;

    validarNomeDoBancoDeTeste(bancoAtual, {
      bancosProtegidos: ambiente.bancosProtegidos,
    });

    if (bancoAtual !== bancoEsperado) {
      throw new ErroAmbienteDeTeste(
        `Conexão de limpeza aponta para "${bancoAtual}", diferente do banco de teste "${bancoEsperado}".`,
      );
    }

    const resultado = await cliente.query(
      `
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public' AND tablename <> 'pgmigrations'
        ORDER BY tablename;
      `,
    );

    const tabelas = (resultado.rows || [])
      .map((linha) => linha.tablename)
      .filter((nome) => IDENTIFICADOR_SEGURO.test(nome));

    if (tabelas.length > 0) {
      const lista = tabelas.map((tabela) => `"${tabela}"`).join(", ");
      await cliente.query(`TRUNCATE TABLE ${lista} RESTART IDENTITY CASCADE;`);
    }

    return { banco: bancoAtual, tabelas };
  });
}

async function apagarBancoDeTeste(nomeDoBanco, opcoes = {}) {
  validarNomeDoBancoDeTeste(nomeDoBanco, opcoes);
  const ambiente = resolverSeguro(opcoes);

  await comCliente(ambiente, BANCO_ADMINISTRATIVO, opcoes, async (cliente) => {
    await cliente.query(
      `DROP DATABASE IF EXISTS "${nomeDoBanco}" WITH (FORCE);`,
    );
  });

  return { banco: nomeDoBanco };
}

module.exports = {
  apagarBancoDeTeste,
  garantirBancoDeTeste,
  limparBancoDeTeste,
  migrarBancoDeTeste,
};
