const { zipSync, strToU8 } = require("fflate");
const documento = require("../../../infra/documento.js");
const { criarPdf } = require("../../fixtures/pdf.js");

afterEach(() => {
  jest.restoreAllMocks();
});

// Uma linha comprida, para a página ter texto de verdade: página com menos
// de 150 caracteres em média conta como escaneada (só carimbo ou cabeçalho).
const CLAUSULA =
  "A empresa deverá apresentar os documentos de habilitação exigidos neste edital, no prazo fixado pelo agente de contratação. " +
  "A falta de qualquer documento leva à inabilitação da licitante, sem prejuízo das sanções previstas em lei.";

// Espera que a promessa falhe com ErroDocumentoIlegivel e o motivo dado.
async function esperarIlegivel(promessa, motivo) {
  await expect(promessa).rejects.toBeInstanceOf(
    documento.ErroDocumentoIlegivel,
  );
  await expect(promessa).rejects.toMatchObject({ motivo });
}

describe("extrairTexto", () => {
  test("PDF: o texto de cada página, na ordem", async () => {
    const paginas = [
      `EDITAL DE PREGÃO 12/2026\nHabilitação jurídica\n${CLAUSULA}`,
      `Certidão negativa de débitos (CND)\n${CLAUSULA}`,
    ];

    expect(await documento.extrairTexto(criarPdf(paginas))).toEqual({
      formato: "pdf",
      arquivoNoZip: null,
      paginas,
    });
  });

  test("PDF sem texto (escaneado): ilegível", async () => {
    await esperarIlegivel(
      documento.extrairTexto(criarPdf(["", "", ""])),
      "escaneado",
    );
  });

  test("PDF quase sem texto em muitas páginas (escaneado com carimbo): ilegível", async () => {
    await esperarIlegivel(
      documento.extrairTexto(
        criarPdf(["Pág. 1", "Pág. 2", "Pág. 3", "Pág. 4"]),
      ),
      "escaneado",
    );
  });

  test("PDF quebrado: ilegível", async () => {
    await esperarIlegivel(
      documento.extrairTexto(strToU8("%PDF-1.4\nisto não é um PDF")),
      "corrompido",
    );
  });

  test("ZIP: lê o PDF com 'edital' no nome, mesmo que não seja o maior", async () => {
    const zip = zipSync({
      "Anexo I - Termo de Referencia.pdf": criarPdf([
        "Termo de referência\n" + "texto longo ".repeat(200),
      ]),
      "pasta/EDITAL PREGAO 12-2026.pdf": criarPdf([
        `EDITAL DE PREGÃO 12/2026\n${CLAUSULA}`,
      ]),
    });

    expect(await documento.extrairTexto(zip)).toEqual({
      formato: "zip",
      arquivoNoZip: "pasta/EDITAL PREGAO 12-2026.pdf",
      paginas: [`EDITAL DE PREGÃO 12/2026\n${CLAUSULA}`],
    });
  });

  test("ZIP sem PDF com 'edital' no nome: lê o maior PDF", async () => {
    const zip = zipSync({
      "pequeno.pdf": criarPdf([`Aviso de dispensa\n${CLAUSULA}`]),
      "grande.pdf": criarPdf(["Termo de referência\n" + "x ".repeat(500)]),
      "planilha.xlsx": strToU8("não é PDF"),
    });

    expect((await documento.extrairTexto(zip)).arquivoNoZip).toBe("grande.pdf");
  });

  test("ZIP sem PDF nenhum: ilegível", async () => {
    const zip = zipSync({ "planilha.xlsx": strToU8("dados") });

    await esperarIlegivel(documento.extrairTexto(zip), "sem_pdf_no_zip");
  });

  test("Word (.docx, que também é ZIP): formato não lido", async () => {
    const docx = zipSync({
      "[Content_Types].xml": strToU8("<Types/>"),
      "word/document.xml": strToU8("<w:document/>"),
    });

    await esperarIlegivel(documento.extrairTexto(docx), "formato");
  });

  test("outro formato: ilegível", async () => {
    await esperarIlegivel(
      documento.extrairTexto(strToU8("texto qualquer")),
      "formato",
    );
  });
});

describe("baixar", () => {
  const URL =
    "https://pncp.gov.br/pncp-api/v1/orgaos/1/compras/2026/1/arquivos/1";

  function simularDownload(corpo, { status = 200, cabecalhos = {} } = {}) {
    return jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response(corpo, { status, headers: cabecalhos }));
  }

  test("devolve os bytes do arquivo", async () => {
    const pdf = criarPdf([CLAUSULA]);
    const fetch = simularDownload(pdf);

    expect(await documento.baixar(URL)).toEqual(pdf);
    expect(fetch).toHaveBeenCalledWith(URL, expect.any(Object));
  });

  test("resposta de erro: ilegível por download", async () => {
    simularDownload("não achou", { status: 404 });

    await esperarIlegivel(documento.baixar(URL), "download");
  });

  test("rede fora do ar: ilegível por download", async () => {
    jest
      .spyOn(global, "fetch")
      .mockRejectedValue(new TypeError("fetch failed"));

    await esperarIlegivel(documento.baixar(URL), "download");
  });

  test("Content-Length acima do limite: nem baixa o corpo", async () => {
    simularDownload("x", { cabecalhos: { "content-length": "999999999" } });

    await esperarIlegivel(
      documento.baixar(URL, { tamanhoMaximo: 1000 }),
      "grande_demais",
    );
  });

  test("sem Content-Length, mas o corpo passa do limite: ilegível", async () => {
    simularDownload(new Uint8Array(2000));

    await esperarIlegivel(
      documento.baixar(URL, { tamanhoMaximo: 1000 }),
      "grande_demais",
    );
  });
});
