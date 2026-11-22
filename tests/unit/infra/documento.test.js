const fs = require("node:fs");
const path = require("node:path");
const { zipSync, strToU8 } = require("fflate");
const documento = require("../../../infra/documento.js");
const ocr = require("../../../infra/ocr.js");
const capacidades = require("../../capacidades.js");
const { criarPdf } = require("../../fixtures/pdf.js");

// ocrmypdf + tesseract-ocr-por na máquina (README); senão o global-setup marca
// capacidades.ocr false e estes testes ficam skipped, não falham.
const testeComOcr = capacidades.ocr ? test : test.skip;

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
      paginasComOcr: [],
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

  test("leitura que passa do tempo: falha temporária, não PDF com defeito", async () => {
    const pdf = criarPdf([CLAUSULA.repeat(50)]);
    const promessa = documento.extrairTexto(pdf, { tempoMaximoMs: 1 });

    await esperarIlegivel(promessa, "tempo_esgotado");
    await expect(promessa).rejects.toMatchObject({
      etapa: "leitura",
      temporario: true,
    });
  });

  test("cada motivo diz a etapa e se é temporário", () => {
    const etapas = Object.fromEntries(
      [
        "download",
        "grande_demais",
        "tempo_esgotado",
        "corrompido",
        "escaneado",
        "formato",
        "sem_pdf_no_zip",
      ].map((motivo) => {
        const erro = new documento.ErroDocumentoIlegivel(motivo);

        return [motivo, [erro.etapa, erro.temporario]];
      }),
    );

    expect(etapas).toEqual({
      download: ["download", true],
      grande_demais: ["download", false],
      tempo_esgotado: ["leitura", true],
      // Já foi defeito do nosso leitor: tenta de novo.
      corrompido: ["leitura", true],
      escaneado: ["leitura", false],
      formato: ["leitura", false],
      sem_pdf_no_zip: ["leitura", false],
    });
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
      paginasComOcr: [],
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

  test("ZIP sem 'edital' no nome: o termo de referência vem antes da minuta maior", async () => {
    const zip = zipSync({
      "Minuta do Contrato.pdf": criarPdf([
        "Minuta do contrato\n" + "cláusula ".repeat(400),
      ]),
      "Anexo I - Termo de Referencia.pdf": criarPdf([
        `Termo de referência\n${CLAUSULA}`,
      ]),
      "Projeto Basico - pranchas.pdf": criarPdf([
        "Projeto\n" + "prancha ".repeat(600),
      ]),
    });

    expect((await documento.extrairTexto(zip)).arquivoNoZip).toBe(
      "Anexo I - Termo de Referencia.pdf",
    );
  });

  test("ZIP: 'edital' no nome de uma minuta não passa na frente do edital", async () => {
    const zip = zipSync({
      "Minuta do Edital - anexo.pdf": criarPdf([
        "Minuta\n" + "texto ".repeat(500),
      ]),
      "Edital PE 12-2026.pdf": criarPdf([`EDITAL\n${CLAUSULA}`]),
    });

    expect((await documento.extrairTexto(zip)).arquivoNoZip).toBe(
      "Edital PE 12-2026.pdf",
    );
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

// OCR em português (OCRmyPDF + Tesseract, infra/ocr.js) nas páginas que
// são só imagem. Precisa do ocrmypdf e do tesseract-ocr-por instalados
// (README).
describe("PDF escaneado: OCR", () => {
  function pdfDeTeste(nome) {
    return new Uint8Array(
      fs.readFileSync(path.join(__dirname, "../../fixtures/ocr", nome)),
    );
  }

  testeComOcr(
    "todo escaneado: lê o texto das imagens e diz quais páginas",
    async () => {
      const lido = await documento.extrairTexto(pdfDeTeste("escaneado.pdf"));

      expect(lido.paginasComOcr).toEqual([1, 2]);
      expect(lido.paginas[0]).toMatch(
        /Certidão Negativa de Débitos relativos aos Tributos/,
      );
      expect(lido.paginas[1]).toMatch(
        /Balanço patrimonial do último exercício/,
      );
    },
    60000,
  );

  testeComOcr(
    "misto: a página de texto fica como estava e só a de imagem passa pelo OCR",
    async () => {
      const lido = await documento.extrairTexto(pdfDeTeste("misto.pdf"));

      expect(lido.paginasComOcr).toEqual([2]);
      expect(lido.paginas[0]).toMatch(/^EDITAL DE PREGÃO ELETRÔNICO/);
      expect(lido.paginas[1]).toMatch(/Balanço patrimonial/);
    },
    60000,
  );

  test("PDF com texto: nem chama o OCR", async () => {
    const aplicar = jest.spyOn(ocr, "aplicar");

    const lido = await documento.extrairTexto(
      criarPdf([`EDITAL\n${CLAUSULA}`, CLAUSULA]),
    );

    expect(lido.paginasComOcr).toEqual([]);
    expect(aplicar).not.toHaveBeenCalled();
  });

  test("sem o OCR instalado: escaneado, como antes", async () => {
    jest.spyOn(ocr, "disponivel").mockResolvedValue(false);

    await esperarIlegivel(
      documento.extrairTexto(pdfDeTeste("escaneado.pdf")),
      "escaneado",
    );
  });

  testeComOcr(
    "o OCR passa do tempo: escaneado longo demais, que não adianta repetir",
    async () => {
      const promessa = documento.extrairTexto(pdfDeTeste("escaneado.pdf"), {
        tempoMaximoDoOcrMs: 1,
      });

      await esperarIlegivel(promessa, "escaneado_longo");
      await expect(promessa).rejects.toMatchObject({
        etapa: "ocr",
        temporario: false,
      });
    },
  );

  testeComOcr(
    "imagem sem texto que o OCR ache: escaneado",
    async () => {
      await esperarIlegivel(
        documento.extrairTexto(criarPdf(["", ""])),
        "escaneado",
      );
    },
    60000,
  );
});
