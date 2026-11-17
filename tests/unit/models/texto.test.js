const texto = require("../../../models/texto.js");

test("tira o acento e deixa minúsculo", () => {
  expect(texto.normalizar("AQUISIÇÃO DE INFORMÁTICA")).toBe(
    "aquisicao de informatica",
  );
});

test("tira todos os acentos do português", () => {
  expect(texto.normalizar("àáâãä éêë íï óôõö úü ç ÀÁÂÃ ÉÊ Í ÓÔÕ ÚÜ Ç")).toBe(
    "aaaaa eee ii oooo uu c aaaa ee i ooo uu c",
  );
});

test("junta espaços repetidos e tira os das pontas", () => {
  expect(texto.normalizar("  luvas   de \t procedimento  ")).toBe(
    "luvas de procedimento",
  );
});

test("quebra de linha vira um espaço só", () => {
  expect(texto.normalizar("linha um\r\nlinha dois\n\nlinha três")).toBe(
    "linha um linha dois linha tres",
  );
});

// Objetos de editais reais do PNCP.
describe("casos reais do PNCP", () => {
  test("caixa alta com acentos", () => {
    expect(
      texto.normalizar(
        "CONTRATAÇÃO DE EMPRESA PARA FORNECIMENTO DE BARRAS MACIÇAS, BUCHAS E TARUGOS.",
      ),
    ).toBe(
      "contratacao de empresa para fornecimento de barras macicas, buchas e tarugos.",
    );
  });

  test("quebra de linha \\r\\n no meio da frase", () => {
    expect(
      texto.normalizar(
        "O presente credenciamento tem por objeto o CREDENCIAMENTO de Pessoas Jurídicas\r\nprestadores de serviços na área de TECNOLOGIA DA INFORMAÇÃO",
      ),
    ).toBe(
      "o presente credenciamento tem por objeto o credenciamento de pessoas juridicas prestadores de servicos na area de tecnologia da informacao",
    );
  });

  test("espaços duplos e triplos", () => {
    expect(
      texto.normalizar(
        "Credenciamento para permissao de uso  onerosa  de bem imovel  locado pelo municipio   Centro de Comercio Popular",
      ),
    ).toBe(
      "credenciamento para permissao de uso onerosa de bem imovel locado pelo municipio centro de comercio popular",
    );
  });
});

test("texto que já está normalizado não muda", () => {
  const normalizado = texto.normalizar("AQUISIÇÃO   DE INFORMÁTICA");

  expect(texto.normalizar(normalizado)).toBe(normalizado);
});

test("null, undefined e vazio viram texto vazio", () => {
  expect(texto.normalizar(null)).toBe("");
  expect(texto.normalizar(undefined)).toBe("");
  expect(texto.normalizar("   ")).toBe("");
});
