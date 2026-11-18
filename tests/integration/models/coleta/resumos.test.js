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

test("gera os resumos depois de salvar os editais, e conta no registro", async () => {
  const gerar = jest
    .spyOn(resumo, "gerarPendentes")
    .mockResolvedValue({ gerados: 3, pulados: 7, comErro: 1 });

  const resultado = await executar();

  expect(gerar).toHaveBeenCalledTimes(1);
  expect(resultado).toMatchObject({
    resumos_gerados: 3,
    resumos_pulados: 7,
    resumos_com_erro: 1,
  });
  expect(await registro(resultado.coleta_id)).toMatchObject({
    resumos_gerados: 3,
    resumos_pulados: 7,
    resumos_com_erro: 1,
  });
});

test("o limite por execução vem da opção resumosPorExecucao", async () => {
  const gerar = jest
    .spyOn(resumo, "gerarPendentes")
    .mockResolvedValue({ gerados: 0, pulados: 0, comErro: 0 });

  await executar({ resumosPorExecucao: 2 });

  expect(gerar.mock.calls[0][0]).toMatchObject({ limite: 2 });
});

test("os lotes somam os resumos no registro", async () => {
  jest
    .spyOn(resumo, "gerarPendentes")
    .mockResolvedValue({ gerados: 2, pulados: 1, comErro: 0 });

  const primeiro = await executar();
  await executar({ coletaId: primeiro.coleta_id });

  expect(await registro(primeiro.coleta_id)).toMatchObject({
    resumos_gerados: 4,
    resumos_pulados: 1,
  });
});

test("erro inesperado no resumo não derruba a coleta: vira um erro registrado", async () => {
  jest
    .spyOn(resumo, "gerarPendentes")
    .mockRejectedValue(new Error("banco caiu no meio"));

  const resultado = await executar();
  const salvo = await registro(resultado.coleta_id);

  expect(resultado.novos).toBe(1);
  expect(resultado.erros).toBe(1);
  expect(salvo.detalhes_dos_erros).toContainEqual({
    erro: "Resumos: banco caiu no meio",
  });
});
