const item = require("../../../models/item.js");

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
const itensDoPregao = require("../../fixtures/pncp/itens-13937149000143-2024-2078.json");
const itensSigilosos = require("../../fixtures/pncp/itens-46374500000194-2026-9448.json");

test("converter fica só com os campos que usamos", () => {
  expect(item.converter(itensDoPregao[0])).toEqual({
    numeroItem: 212776,
    descricao: "BATATA, do reino, inglesa, de primeira",
    quantidade: 60,
    valorUnitarioEstimado: 8.23,
    valorTotal: 493.8,
    unidadeMedida: "Kg",
    materialOuServico: "M",
    orcamentoSigiloso: false,
    tipoBeneficio: 1,
    tipoBeneficioNome: "Participação exclusiva para ME/EPP",
    catalogoCodigoItem: null,
    ncmNbsCodigo: null,
  });
});

test("valor 0 vira null, como no edital (orçamento sigiloso)", () => {
  const convertido = item.converter(itensSigilosos[0]);

  expect(itensSigilosos[0].valorUnitarioEstimado).toBe(0);
  expect(itensSigilosos[0].valorTotal).toBe(0);

  expect(convertido).toMatchObject({
    valorUnitarioEstimado: null,
    valorTotal: null,
    orcamentoSigiloso: true,
    quantidade: 2500,
    catalogoCodigoItem: "619223",
    ncmNbsCodigo: "90183999",
  });
});

test("converter devolve as mesmas chaves mesmo com item vazio", () => {
  const completo = item.converter(itensDoPregao[0]);
  const vazio = item.converter({});

  expect(Object.keys(vazio)).toEqual(Object.keys(completo));
  expect(Object.values(vazio).every((valor) => valor === null)).toBe(true);
});
