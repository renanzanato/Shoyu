const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const ramo = require("../../../../models/ramo.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

// reclassificarTodos percorre todos os editais do banco de desenvolvimento,
// que tem milhares depois de uma coleta completa: os 5 s padrão não bastam.
jest.setTimeout(120_000);

const PREFIXO = "teste-ramo-reclassificar-";

async function salvarEdital(nome, objeto, { ramos, itens = [] }) {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: objeto,
    dataEncerramentoProposta: null,
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
  });

  await item.substituirDoEdital(
    PREFIXO + nome,
    itens.map((descricao, indice) => ({ numeroItem: indice + 1, descricao })),
  );

  await database.query({
    text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + nome, ramos],
  });
}

async function ramosDe(nome) {
  const resultado = await database.query({
    text: "SELECT ramos FROM editais WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + nome],
  });

  return resultado.rows[0].ramos;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(limpar);
afterAll(limpar);

test("refaz os ramos dos editais já salvos com as regras atuais", async () => {
  // Classificados antes da exceção da luva: a obra virou "saúde".
  await salvarEdital("obra", "Execução de obra de ampliação da escola", {
    ramos: ["saude", "obras"],
    itens: ["LUVA SIMPLES, PVC, SERIE NORMAL, ESGOTO PREDIAL, DN 50 MM"],
  });
  // E antes de existir o ramo EPI.
  await salvarEdital("luvas", "Aquisição de bens comuns", {
    ramos: ["saude"],
    itens: ["LUVA NITRÍLICA PARA PROCEDIMENTO, TAMANHO M"],
  });
  // Ainda não classificado: fica como está, a coleta é quem classifica.
  await salvarEdital("pendente", "Aquisição de medicamentos", {
    ramos: null,
  });

  const resumo = await ramo.reclassificarTodos({ tamanhoDoLote: 50 });

  expect(await ramosDe("obra")).toEqual(["obras"]);
  expect(await ramosDe("luvas")).toEqual(["saude", "epi"]);
  expect(await ramosDe("pendente")).toBeNull();

  // O banco de desenvolvimento pode ter outros editais; os dois daqui
  // certamente mudaram.
  expect(resumo.alterados).toBeGreaterThanOrEqual(2);
  expect(resumo.total).toBeGreaterThanOrEqual(resumo.alterados);
});

test("rodar de novo não muda nada", async () => {
  await salvarEdital("obra", "Execução de obra de ampliação da escola", {
    ramos: ["obras"],
    itens: ["LUVA SIMPLES, PVC, SERIE NORMAL, ESGOTO PREDIAL, DN 50 MM"],
  });

  await ramo.reclassificarTodos();
  const segunda = await ramo.reclassificarTodos();

  expect(segunda.alterados).toBe(0);
  expect(await ramosDe("obra")).toEqual(["obras"]);
});
