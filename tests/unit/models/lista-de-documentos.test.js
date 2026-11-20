const lista = require("../../../models/lista-de-documentos.js");
const { DOCUMENTOS } = require("../../../models/documentos.js");

const TIPOS = [
  "certidao_federal",
  "certidao_fgts",
  "certidao_trabalhista",
  "certidao_estadual",
  "certidao_municipal",
  "certidao_falencia",
  "balanco",
  "contrato_social",
  "atestado_capacidade",
];

test("os documentos mais comuns, nesta ordem", () => {
  expect(lista.DOCUMENTOS_DA_EMPRESA.map(({ tipo }) => tipo)).toEqual(TIPOS);
});

test("cada tipo é o mesmo do checklist dos editais", () => {
  for (const tipo of TIPOS) expect(Object.hasOwn(DOCUMENTOS, tipo)).toBe(true);
});

test.each(TIPOS)("%s: nome, se tem validade e como obter", (tipo) => {
  const documento = lista.buscar(tipo);

  expect(typeof documento.nome).toBe("string");
  expect(documento.nome.length).toBeGreaterThan(3);
  expect(typeof documento.temValidade).toBe("boolean");
  // Ou o site oficial, ou o passo a passo do Shoyu.
  if (documento.comoObter.site) {
    expect(documento.comoObter.site).toMatch(/^https:\/\//);
  } else {
    expect(documento.comoObter.passos.length).toBeGreaterThan(0);
  }
});

test("as certidões têm validade; contrato, balanço e atestado não", () => {
  const comValidade = lista.DOCUMENTOS_DA_EMPRESA.filter(
    (documento) => documento.temValidade,
  ).map(({ tipo }) => tipo);

  expect(comValidade).toEqual(
    TIPOS.filter((tipo) => tipo.startsWith("certidao_")),
  );
});

test("o link do Como obter: o site oficial ou a página do passo a passo", () => {
  expect(lista.linkComoObter(lista.buscar("certidao_federal"))).toMatch(
    /^https:\/\/.*receita/,
  );
  expect(lista.linkComoObter(lista.buscar("contrato_social"))).toBe(
    "/documentos/como-obter/contrato_social",
  );
});

test("tipo que não está na lista: null", () => {
  expect(lista.buscar("passaporte")).toBeNull();
  expect(lista.buscar("toString")).toBeNull();
});

test("sem emoji nos textos", () => {
  const texto = JSON.stringify(lista.DOCUMENTOS_DA_EMPRESA);

  expect(texto).not.toMatch(/\p{Extended_Pictographic}/u);
});
