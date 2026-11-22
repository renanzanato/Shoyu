const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const pncp = require("../../../../infra/pncp.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");

beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-revalidacao-";

const COMPRA = {
  numeroControlePNCP: PREFIXO + "1",
  anoCompra: 2030,
  sequencialCompra: 1,
  objetoCompra: "Objeto revalidado",
  dataAtualizacaoGlobal: "2030-06-01T10:00:00",
  dataEncerramentoProposta: "2030-07-01T10:00:00",
  orgaoEntidade: { cnpj: "11111111000111" },
  situacaoCompraId: 2,
  situacaoCompraNome: "Revogada",
};

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(limpar);
afterEach(limpar);

test("revalidarEstoque atualiza edital sem conferência recente", async () => {
  await edital.salvar({
    ...COMPRA,
    dataAtualizacaoGlobal: "2030-05-01T10:00:00",
    situacaoCompraId: 1,
    situacaoCompraNome: "Divulgada no PNCP",
  });

  await database.query({
    text: `
      UPDATE conferencias
      SET conferido_em = now() - interval '5 hours'
      WHERE edital_id = (SELECT id FROM editais WHERE numero_controle_pncp = $1);
    `,
    values: [COMPRA.numeroControlePNCP],
  });

  jest.spyOn(pncp, "buscarCompra").mockResolvedValue(COMPRA);
  jest.spyOn(pncp, "buscarItens").mockResolvedValue([]);
  jest.spyOn(pncp, "buscarArquivos").mockResolvedValue([]);

  const resultado = await coleta.revalidarEstoque({
    limite: 10,
    pausaMs: 0,
    esperar: async () => {},
  });

  expect(resultado.atualizados + resultado.inalterados).toBeGreaterThanOrEqual(
    1,
  );

  const linha = await database.query({
    text: "SELECT situacao_compra_id FROM editais WHERE numero_controle_pncp = $1;",
    values: [COMPRA.numeroControlePNCP],
  });

  expect(linha.rows[0].situacao_compra_id).toBe(2);
});
