const database = require("../../../infra/database.js");
const edital = require("../../../models/edital.js");
const retencao = require("../../../models/retencao.js");

const PREFIXO = "teste-retencao-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

function itemPncp(nome, dias) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2026,
    sequencialCompra: 7,
    objetoCompra: "Aquisição de bens comuns",
    valorTotalEstimado: 1000,
    modalidadeId: 6,
    dataEncerramentoProposta: daquiADias(dias),
    dataAtualizacaoGlobal: "2026-10-01T10:00:00",
    orgaoEntidade: { cnpj: "11111111000111", razaoSocial: "ÓRGÃO TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
  };
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM editais_arquivados WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(limpar);
afterAll(limpar);

test("edital encerrado há mais de 30 dias vira agregado e sai do quente", async () => {
  await edital.salvar(itemPncp("antigo", -40));
  await edital.salvar(itemPncp("recente", 10));

  const resultado = await retencao.aplicar();
  expect(resultado.arquivados).toBeGreaterThanOrEqual(1);

  const restantes = await database.query({
    text: "SELECT numero_controle_pncp FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  expect(restantes.rows.map((l) => l.numero_controle_pncp)).toEqual([
    PREFIXO + "recente",
  ]);

  const arquivado = await database.query({
    text: "SELECT * FROM editais_arquivados WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + "antigo"],
  });
  expect(arquivado.rowCount).toBe(1);
  expect(arquivado.rows[0].orgao_cnpj).toBe("11111111000111");

  const agregado = await database.query({
    text: "SELECT * FROM historico_agregado WHERE uf = 'SP' AND modalidade_id = 6;",
  });
  expect(agregado.rowCount).toBeGreaterThanOrEqual(1);
  const total = agregado.rows.reduce(
    (soma, linha) => soma + Number(linha.editais),
    0,
  );
  expect(total).toBeGreaterThanOrEqual(1);
});

test("segunda rodada sem candidato não arquiva nada", async () => {
  await edital.salvar(itemPncp("recente", 10));
  const resultado = await retencao.aplicar({ dias: 3650 });
  expect(resultado.arquivados).toBe(0);
});
