jest.mock("pg");

const { Client } = require("pg");
const database = require("../../../infra/database.js");

let cliente;
let ambienteOriginal;

const VARIAVEIS_DO_BANCO = [
  "POSTGRES_HOST",
  "POSTGRES_PORT",
  "POSTGRES_USER",
  "POSTGRES_DB",
  "POSTGRES_PASSWORD",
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
