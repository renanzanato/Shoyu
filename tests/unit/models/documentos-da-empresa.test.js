const database = require("../../../infra/database.js");
const certidoes = require("../../../models/certidoes.js");
const documentosDaEmpresa = require("../../../models/documentos-da-empresa.js");

const HOJE = new Date("2026-11-21T12:00:00-03:00");

function linhaEnviada(tipo, validade) {
  return {
    tipo,
    nome_arquivo: `${tipo}.pdf`,
    validade,
    enviado_em: new Date("2026-01-10T12:00:00Z"),
    tamanho: 100,
  };
}

function certidao(documento, campos = {}) {
  return {
    documento,
    situacao: "regular",
    validade: "2027-01-31",
    comprovante: "https://exemplo.test/certidao",
    ...campos,
  };
}

afterEach(() => jest.restoreAllMocks());

test("certidão automática válida prevalece sobre PDF antigo vencido", async () => {
  jest.spyOn(database, "query").mockResolvedValue({
    rows: [linhaEnviada("certidao_fgts", "2026-10-31")],
  });
  jest.spyOn(certidoes, "daEmpresa").mockResolvedValue({
    certidao_fgts: certidao("certidao_fgts"),
  });

  const resultado = await documentosDaEmpresa.listar("usuario", "empresa", {
    hoje: HOJE,
    cnpj: "12345678000195",
  });
  const fgts = resultado.documentos.find(
    ({ tipo }) => tipo === "certidao_fgts",
  );

  expect(fgts).toMatchObject({
    situacao: "valida",
    enviado: { validade: "2026-10-31" },
    consultada: { validade: "2027-01-31" },
  });
});

test("certidão automática vencida aparece como vencida", async () => {
  jest.spyOn(database, "query").mockResolvedValue({ rows: [] });
  jest.spyOn(certidoes, "daEmpresa").mockResolvedValue({
    certidao_federal: certidao("certidao_federal", {
      validade: "2026-11-20",
    }),
  });

  const resultado = await documentosDaEmpresa.listar("usuario", "empresa", {
    hoje: HOJE,
    cnpj: "12345678000195",
  });
  const federal = resultado.documentos.find(
    ({ tipo }) => tipo === "certidao_federal",
  );

  expect(federal.situacao).toBe("vencida");
  expect(resultado.resumo).toMatchObject({ vencida: 1, faltando: 8 });
});

test("certidão irregular não conta como documento válido", async () => {
  jest.spyOn(database, "query").mockResolvedValue({ rows: [] });
  jest.spyOn(certidoes, "daEmpresa").mockResolvedValue({
    certidao_trabalhista: certidao("certidao_trabalhista", {
      situacao: "irregular",
      validade: null,
    }),
  });

  const resultado = await documentosDaEmpresa.listar("usuario", "empresa", {
    hoje: HOJE,
    cnpj: "12345678000195",
  });
  const trabalhista = resultado.documentos.find(
    ({ tipo }) => tipo === "certidao_trabalhista",
  );

  expect(trabalhista).toMatchObject({
    situacao: "faltando",
    enviado: null,
  });
  expect(trabalhista).not.toHaveProperty("consultada");
});
