const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const pncp = require("../../../../infra/pncp.js");
const coleta = require("../../../../models/coleta.js");
const resumo = require("../../../../models/resumo.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-coleta-resumos-";

let idsDasColetasDeTeste = [];

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM coletas WHERE id = ANY($1);",
    values: [idsDasColetasDeTeste],
  });

  idsDasColetasDeTeste = [];
}

beforeEach(() => {
  jest.spyOn(pncp, "buscarPropostasAbertas").mockResolvedValue({
    data: [
      {
        numeroControlePNCP: PREFIXO + "edital",
        anoCompra: 2026,
        sequencialCompra: 1,
        objetoCompra: "Luvas",
        dataAtualizacaoGlobal: "2026-09-30T10:39:54",
        orgaoEntidade: { cnpj: "11111111000111" },
      },
    ],
    totalPaginas: 1,
  });
  jest.spyOn(pncp, "buscarItens").mockResolvedValue([]);
  jest.spyOn(pncp, "buscarArquivos").mockResolvedValue([]);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

async function executar(opcoes = {}) {
  const resultado = await coleta.executar({
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });

  idsDasColetasDeTeste.push(resultado.coleta_id);

  return resultado;
}

async function registro(id) {
  const resultado = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [id],
  });

  return resultado.rows[0];
}

test("a coleta não chama a IA: só coleta e organiza", async () => {
  const gerar = jest.spyOn(resumo, "gerarPendentes");

  const resultado = await executar();

  expect(gerar).not.toHaveBeenCalled();
  expect(resultado.novos).toBe(1);
  expect(resultado.erros).toBe(0);
  expect(resultado).not.toHaveProperty("resumos_gerados");
  expect(await registro(resultado.coleta_id)).not.toHaveProperty(
    "resumos_gerados",
  );
});
