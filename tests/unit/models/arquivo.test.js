const arquivo = require("../../../models/arquivo.js");

// Resposta real do PNCP (ver docs/pncp-itens-e-arquivos.md).
const arquivosDaDispensa = require("../../fixtures/pncp/arquivos-46634044000174-2024-166.json");

test("converter fica só com os campos que usamos", () => {
  expect(arquivo.converter(arquivosDaDispensa[1])).toEqual({
    sequencialDocumento: 2,
    titulo: "12.tr.pdf",
    tipoDocumentoId: 4,
    tipoDocumentoNome: "Termo de Referência",
    url: "https://pncp.gov.br/pncp-api/v1/orgaos/46634044000174/compras/2024/166/arquivos/2",
    dataPublicacaoPncp: "2024-08-19T15:49:11-03:00",
  });
});

test("tira as aspas que o PNCP às vezes manda dentro do título", () => {
  expect(arquivosDaDispensa[0].titulo).toBe('"aviso.compras.312.pdf"');
  expect(arquivo.converter(arquivosDaDispensa[0]).titulo).toBe(
    "aviso.compras.312.pdf",
  );
});

test("título sem aspas fica como veio", () => {
  const convertido = arquivo.converter({
    ...arquivosDaDispensa[0],
    titulo: "Edital e anexos.pdf",
  });

  expect(convertido.titulo).toBe("Edital e anexos.pdf");
});

test("converter devolve as mesmas chaves mesmo com arquivo vazio", () => {
  const completo = arquivo.converter(arquivosDaDispensa[0]);
  const vazio = arquivo.converter({});

  expect(Object.keys(vazio)).toEqual(Object.keys(completo));
  expect(Object.values(vazio).every((valor) => valor === null)).toBe(true);
});
