jest.mock("pg");

const { Client } = require("pg");
const {
  ErroBancoDeDesenvolvimentoProtegido,
} = require("../../../infra/ambiente-de-teste.js");
const database = require("../../../infra/database.js");

let cliente;
let ambienteOriginal;

const VARIAVEIS_DO_BANCO = [
  "POSTGRES_HOST",
  "POSTGRES_PORT",
  "POSTGRES_USER",
  "POSTGRES_DB",
  "POSTGRES_PASSWORD",
  "SHOYU_MODO_DE_TESTE",
];

beforeEach(() => {
  ambienteOriginal = Object.fromEntries(
    VARIAVEIS_DO_BANCO.map((nome) => [nome, process.env[nome]]),
  );

  cliente = {
    connect: jest.fn().mockResolvedValue(),
    query: jest.fn().mockResolvedValue({ rows: [{ soma: 2 }] }),
    end: jest.fn().mockResolvedValue(),
  };

  Client.mockReset();
  Client.mockImplementation(() => cliente);
});

afterEach(() => {
  for (const nome of VARIAVEIS_DO_BANCO) {
    if (ambienteOriginal[nome] === undefined) {
      delete process.env[nome];
    } else {
      process.env[nome] = ambienteOriginal[nome];
    }
  }
});

test("query devolve o resultado e fecha a conexão", async () => {
  const resultado = await database.query("SELECT 1 + 1 AS soma;");

  expect(cliente.query).toHaveBeenCalledWith("SELECT 1 + 1 AS soma;");
  expect(resultado.rows).toEqual([{ soma: 2 }]);
  expect(cliente.end).toHaveBeenCalledTimes(1);
});

test("query fecha a conexão mesmo quando a consulta falha", async () => {
  cliente.query.mockRejectedValue(new Error("consulta inválida"));

  await expect(database.query("SELECT errado;")).rejects.toThrow(
    "consulta inválida",
  );
  expect(cliente.end).toHaveBeenCalledTimes(1);
});

test("query fecha a conexão mesmo quando a conexão falha", async () => {
  cliente.connect.mockRejectedValue(new Error("banco fora do ar"));

  await expect(database.query("SELECT 1;")).rejects.toThrow("banco fora do ar");
  expect(cliente.query).not.toHaveBeenCalled();
  expect(cliente.end).toHaveBeenCalledTimes(1);
});

test("query usa as credenciais das variáveis de ambiente", async () => {
  delete process.env.SHOYU_MODO_DE_TESTE;
  process.env.POSTGRES_HOST = "localhost";
  process.env.POSTGRES_PORT = "5432";
  process.env.POSTGRES_USER = "usuario";
  process.env.POSTGRES_DB = "banco";
  process.env.POSTGRES_PASSWORD = "senha";

  await database.query("SELECT 1;");

  expect(Client).toHaveBeenCalledWith({
    host: "localhost",
    port: "5432",
    user: "usuario",
    database: "banco",
    password: "senha",
  });
});

test.each(["shoyu", "banco", "postgres"])(
  "em modo de teste, recusa abrir conexão com banco protegido ou sem sufixo de teste (%p)",
  async (banco) => {
    process.env.SHOYU_MODO_DE_TESTE = "1";
    process.env.POSTGRES_DB = banco;

    await expect(database.query("SELECT 1;")).rejects.toThrow(
      ErroBancoDeDesenvolvimentoProtegido,
    );
    expect(Client).not.toHaveBeenCalled();
  },
);

test("em modo de teste, permite conectar no banco de teste e fecha a conexão", async () => {
  process.env.SHOYU_MODO_DE_TESTE = "1";
  process.env.POSTGRES_DB = "shoyu_teste";

  const resultado = await database.query("SELECT 1 + 1 AS soma;");

  expect(resultado.rows).toEqual([{ soma: 2 }]);
  expect(Client).toHaveBeenCalledWith(
    expect.objectContaining({ database: "shoyu_teste" }),
  );
  expect(cliente.end).toHaveBeenCalledTimes(1);
});

describe("transacao", () => {
  test("executa BEGIN, o callback no cliente dedicado, COMMIT e fecha a conexão", async () => {
    const consultas = [];
    cliente.query.mockImplementation(async (consulta) => {
      consultas.push(consulta);
      return { rows: [{ id: "edital-1" }] };
    });

    const resultado = await database.transacao(async (tx) => {
      const linha = await tx.query("INSERT INTO editais RETURNING id;");
      await tx.query({
        text: "INSERT INTO conferencias VALUES ($1);",
        values: [linha.rows[0].id],
      });

      return linha.rows[0].id;
    });

    expect(resultado).toBe("edital-1");
    expect(Client).toHaveBeenCalledTimes(1);
    expect(cliente.connect).toHaveBeenCalledTimes(1);
    expect(consultas).toEqual([
      "BEGIN;",
      "INSERT INTO editais RETURNING id;",
      {
        text: "INSERT INTO conferencias VALUES ($1);",
        values: ["edital-1"],
      },
      "COMMIT;",
    ]);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("faz ROLLBACK, propaga o erro original e fecha a conexão quando o callback falha", async () => {
    const consultas = [];
    cliente.query.mockImplementation(async (consulta) => {
      consultas.push(consulta);

      if (consulta === "UPDATE quebrado;") {
        throw new Error("falha no meio da transação");
      }

      return { rows: [] };
    });

    await expect(
      database.transacao(async (tx) => {
        await tx.query("INSERT INTO itens VALUES (1);");
        await tx.query("UPDATE quebrado;");
      }),
    ).rejects.toThrow("falha no meio da transação");

    expect(consultas).toEqual([
      "BEGIN;",
      "INSERT INTO itens VALUES (1);",
      "UPDATE quebrado;",
      "ROLLBACK;",
    ]);
    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("preserva o erro original e fecha a conexão mesmo se o ROLLBACK também falhar", async () => {
    cliente.query.mockImplementation(async (consulta) => {
      if (consulta === "UPDATE quebrado;") {
        throw new Error("erro original");
      }

      if (consulta === "ROLLBACK;") {
        throw new Error("conexão caiu no rollback");
      }

      return { rows: [] };
    });

    await expect(
      database.transacao(async (tx) => {
        await tx.query("UPDATE quebrado;");
      }),
    ).rejects.toThrow("erro original");

    expect(cliente.end).toHaveBeenCalledTimes(1);
  });

  test("não chama ROLLBACK e fecha a conexão quando connect ou BEGIN falha", async () => {
    cliente.connect.mockRejectedValueOnce(new Error("banco indisponível"));

    await expect(database.transacao(async () => "ok")).rejects.toThrow(
      "banco indisponível",
    );
    expect(cliente.query).not.toHaveBeenCalled();
    expect(cliente.end).toHaveBeenCalledTimes(1);

    cliente.connect.mockResolvedValue();
    cliente.query.mockRejectedValueOnce(new Error("falha no BEGIN"));

    await expect(database.transacao(async () => "ok")).rejects.toThrow(
      "falha no BEGIN",
    );
    expect(cliente.query).toHaveBeenCalledTimes(1);
    expect(cliente.query).toHaveBeenCalledWith("BEGIN;");
    expect(cliente.end).toHaveBeenCalledTimes(2);
  });

  test.each(["shoyu", "banco", "postgres"])(
    "em modo de teste, recusa abrir transação em banco protegido ou sem sufixo de teste (%p)",
    async (banco) => {
      process.env.SHOYU_MODO_DE_TESTE = "1";
      process.env.POSTGRES_DB = banco;

      await expect(database.transacao(async () => "ok")).rejects.toThrow(
        ErroBancoDeDesenvolvimentoProtegido,
      );
      expect(Client).not.toHaveBeenCalled();
    },
  );
});
