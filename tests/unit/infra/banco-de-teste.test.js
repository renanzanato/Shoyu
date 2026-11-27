const { ErroAmbienteDeTeste } = require("../../../infra/ambiente-de-teste.js");
const {
  apagarBancoDeTeste,
  garantirBancoDeTeste,
  limparBancoDeTeste,
  migrarBancoDeTeste,
} = require("../../../infra/banco-de-teste.js");

const ENV_DEV_PADRAO = {
  POSTGRES_HOST: "localhost",
  POSTGRES_PORT: "5432",
  POSTGRES_USER: "shoyu",
  POSTGRES_DB: "shoyu",
  POSTGRES_PASSWORD: "senha-dev",
  DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/shoyu",
};

function criarMockCliente(handler) {
  const consultas = [];
  const cliente = {
    connect: jest.fn().mockResolvedValue(),
    query: jest.fn(async (sql, valores) => {
      consultas.push({ sql, valores });
      if (handler) return handler(sql, valores, consultas);
      return { rows: [], rowCount: 0 };
    }),
    end: jest.fn().mockResolvedValue(),
  };

  return { cliente, consultas };
}

describe("trava antes de abrir conexão ou rodar migration", () => {
  test.each(["shoyu", "postgres", "template1", "shoyu_dev"])(
    "recusa %p em todas as operações sem conectar nem migrar",
    async (bancoInseguro) => {
      const criarCliente = jest.fn();
      const executarMigracao = jest.fn();
      const opcoes = {
        env: { POSTGRES_DB_TESTE: bancoInseguro },
        envDev: ENV_DEV_PADRAO,
        criarCliente,
        executarMigracao,
      };

      await expect(garantirBancoDeTeste(opcoes)).rejects.toMatchObject({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      });
      await expect(migrarBancoDeTeste(opcoes)).rejects.toMatchObject({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      });
      await expect(limparBancoDeTeste(opcoes)).rejects.toMatchObject({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      });
      await expect(
        apagarBancoDeTeste(bancoInseguro, opcoes),
      ).rejects.toMatchObject({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      });

      expect(criarCliente).not.toHaveBeenCalled();
      expect(executarMigracao).not.toHaveBeenCalled();
    },
  );
});

describe("garantirBancoDeTeste", () => {
  test("conecta no banco postgres e cria o banco de teste quando ele não existe", async () => {
    const { cliente, consultas } = criarMockCliente((sql) => {
      if (sql.includes("FROM pg_database")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    });
    const criarCliente = jest.fn(() => cliente);

    const resultado = await garantirBancoDeTeste({
      env: {},
      envDev: ENV_DEV_PADRAO,
      criarCliente,
    });

    expect(resultado).toEqual({ banco: "shoyu_teste", criado: true });
    expect(criarCliente).toHaveBeenCalledWith({
      host: "localhost",
      port: 5432,
      user: "shoyu",
      password: "senha-dev",
      database: "postgres",
    });
    expect(consultas).toEqual([
      {
        sql: "SELECT 1 FROM pg_database WHERE datname = $1;",
        valores: ["shoyu_teste"],
      },
      {
        sql: 'CREATE DATABASE "shoyu_teste";',
        valores: undefined,
      },
    ]);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("não cria o banco quando ele já existe", async () => {
    const { cliente, consultas } = criarMockCliente(() => ({
      rows: [{ "?column?": 1 }],
      rowCount: 1,
    }));
    const criarCliente = jest.fn(() => cliente);

    const resultado = await garantirBancoDeTeste({
      env: { POSTGRES_DB_TESTE: "shoyu_teste_2" },
      envDev: ENV_DEV_PADRAO,
      criarCliente,
    });

    expect(resultado).toEqual({ banco: "shoyu_teste_2", criado: false });
    expect(consultas).toHaveLength(1);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("tolera corrida 42P04 ao criar o banco e sempre fecha a conexão", async () => {
    const { cliente } = criarMockCliente((sql) => {
      if (sql.includes("CREATE DATABASE")) {
        const erro = new Error("duplicate_database");
        erro.code = "42P04";
        throw erro;
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(
      garantirBancoDeTeste({
        env: {},
        envDev: ENV_DEV_PADRAO,
        criarCliente: () => cliente,
      }),
    ).resolves.toEqual({ banco: "shoyu_teste", criado: false });
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("fecha a conexão mesmo quando a consulta falha", async () => {
    const { cliente } = criarMockCliente(() => {
      throw new Error("falha inesperada");
    });

    await expect(
      garantirBancoDeTeste({
        env: {},
        envDev: ENV_DEV_PADRAO,
        criarCliente: () => cliente,
      }),
    ).rejects.toThrow("falha inesperada");
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });
});

describe("migrarBancoDeTeste", () => {
  test("garante o banco de teste e executa node-pg-migrate com DATABASE_URL de teste", async () => {
    const { cliente } = criarMockCliente(() => ({ rows: [{}], rowCount: 1 }));
    const criarCliente = jest.fn(() => cliente);
    const executarMigracao = jest.fn(() => "No migrations to run!");

    const resultado = await migrarBancoDeTeste({
      env: { POSTGRES_DB_TESTE: "shoyu_teste_paralelo" },
      envDev: ENV_DEV_PADRAO,
      criarCliente,
      executarMigracao,
    });

    expect(resultado).toEqual({
      banco: "shoyu_teste_paralelo",
      saida: "No migrations to run!",
    });
    expect(criarCliente).toHaveBeenCalledWith(
      expect.objectContaining({ database: "postgres" }),
    );
    expect(executarMigracao).toHaveBeenCalledWith(
      expect.objectContaining({
        banco: "shoyu_teste_paralelo",
        databaseUrl:
          "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste_paralelo",
        env: expect.objectContaining({
          POSTGRES_DB: "shoyu_teste_paralelo",
          DATABASE_URL:
            "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste_paralelo",
        }),
      }),
    );
  });
});

describe("limparBancoDeTeste", () => {
  test("confere current_database(), exclui pgmigrations e executa TRUNCATE RESTART IDENTITY CASCADE", async () => {
    const { cliente, consultas } = criarMockCliente((sql) => {
      if (sql.includes("current_database")) {
        return { rows: [{ banco: "shoyu_teste" }], rowCount: 1 };
      }
      if (sql.includes("FROM pg_tables")) {
        return {
          rows: [{ tablename: "coletas" }, { tablename: "editais" }],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const criarCliente = jest.fn(() => cliente);

    const resultado = await limparBancoDeTeste({
      env: {},
      envDev: ENV_DEV_PADRAO,
      criarCliente,
    });

    expect(resultado).toEqual({
      banco: "shoyu_teste",
      tabelas: ["coletas", "editais"],
    });
    expect(criarCliente).toHaveBeenCalledWith(
      expect.objectContaining({ database: "shoyu_teste" }),
    );
    expect(consultas[2].sql).toBe(
      'TRUNCATE TABLE "coletas", "editais" RESTART IDENTITY CASCADE;',
    );
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("não executa TRUNCATE quando não há tabelas de aplicação", async () => {
    const { cliente, consultas } = criarMockCliente((sql) => {
      if (sql.includes("current_database")) {
        return { rows: [{ banco: "shoyu_teste" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    const resultado = await limparBancoDeTeste({
      env: {},
      envDev: ENV_DEV_PADRAO,
      criarCliente: () => cliente,
    });

    expect(resultado).toEqual({ banco: "shoyu_teste", tabelas: [] });
    expect(consultas).toHaveLength(2);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("aborta antes de listar ou truncar se current_database() devolver banco protegido ou divergente", async () => {
    const { cliente, consultas } = criarMockCliente((sql) => {
      if (sql.includes("current_database")) {
        return { rows: [{ banco: "shoyu" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(
      limparBancoDeTeste({
        env: {},
        envDev: ENV_DEV_PADRAO,
        criarCliente: () => cliente,
      }),
    ).rejects.toMatchObject({
      name: "ErroBancoDeDesenvolvimentoProtegido",
    });
    expect(consultas).toHaveLength(1);
    expect(cliente.end).toHaveBeenCalledTimes(1);

    const divergente = criarMockCliente((sql) => {
      if (sql.includes("current_database")) {
        return { rows: [{ banco: "shoyu_teste_outro" }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    await expect(
      limparBancoDeTeste({
        env: {},
        envDev: ENV_DEV_PADRAO,
        criarCliente: () => divergente.cliente,
      }),
    ).rejects.toThrow(ErroAmbienteDeTeste);
    expect(divergente.consultas).toHaveLength(1);
  });
});

describe("apagarBancoDeTeste", () => {
  test("conecta em postgres e remove o banco de teste validado", async () => {
    const { cliente, consultas } = criarMockCliente();
    const criarCliente = jest.fn(() => cliente);

    await apagarBancoDeTeste("shoyu_teste_temp", {
      env: {},
      envDev: ENV_DEV_PADRAO,
      criarCliente,
    });

    expect(criarCliente).toHaveBeenCalledWith(
      expect.objectContaining({ database: "postgres" }),
    );
    expect(consultas).toEqual([
      {
        sql: 'DROP DATABASE IF EXISTS "shoyu_teste_temp" WITH (FORCE);',
        valores: undefined,
      },
    ]);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });
});
