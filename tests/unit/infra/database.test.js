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
