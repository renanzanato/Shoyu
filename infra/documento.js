// Baixa um arquivo de edital do PNCP e tira o texto dele, página por página.
// Sem regra de negócio: o que fazer com o texto fica em models/exigencias.js.
// Lê PDF, direto ou dentro de ZIP; o resto (Word, planilha, PDF escaneado)
// vira ErroDocumentoIlegivel com o motivo, nunca texto vazio.
// Ver docs/exigencias-do-edital-em-pdf.md.
const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { unzipSync } = require("fflate");
const ocr = require("./ocr.js");

// Na amostra, o maior arquivo tinha 26 MB.
const TAMANHO_MAXIMO = 40 * 1024 * 1024;

const TEMPO_MAXIMO_DO_DOWNLOAD_MS = 60_000;

// Um edital de 227 páginas levou 7 s para ser lido.
const TEMPO_MAXIMO_DA_LEITURA_MS = 60_000;

// O leitor roda numa worker thread: ler um PDF grande ocupa a CPU por
// segundos e travaria o servidor para todo mundo. O caminho parte da raiz do
// projeto, porque o Next empacota este arquivo e o __dirname deixa de valer.
const LEITOR_DE_PDF = path.join(process.cwd(), "infra", "pdf-em-texto.js");

// Menos que isso, em média por página, é PDF escaneado: só sobra carimbo,
// número de página ou cabeçalho.
const CARACTERES_POR_PAGINA_NO_MINIMO = 150;

// Página com menos que isso é imagem (ou em branco): passa pelo OCR. O
// OCRmyPDF pula a que já tem algum texto.
const CARACTERES_DA_PAGINA_EM_IMAGEM = 30;

// O OCR leva de 1 a 3 s por página nesta máquina.
const TEMPO_MAXIMO_DO_OCR_MS = 300_000;

// Cada motivo: a mensagem para a pessoa, a etapa em que falhou (download
// ou leitura) e se é temporário (pode dar certo tentando de novo; quem
// chama não guarda o resultado).
const MOTIVOS = {
  download: {
    mensagem: "Não deu para baixar o arquivo do edital.",
    etapa: "download",
    temporario: true,
  },
  grande_demais: {
    mensagem: "O arquivo do edital é grande demais para ler aqui.",
    etapa: "download",
    temporario: false,
  },
  tempo_esgotado: {
    mensagem: "A leitura do arquivo do edital passou do tempo.",
    etapa: "leitura",
    temporario: true,
  },
  // Já foi defeito do nosso leitor, não do PDF: tenta de novo.
  corrompido: {
    mensagem: "O PDF do edital está com defeito e não abriu.",
    etapa: "leitura",
    temporario: true,
  },
  escaneado_longo: {
    mensagem:
      "O edital é um PDF escaneado longo demais para ler o texto das imagens aqui.",
    etapa: "ocr",
    temporario: false,
  },
  escaneado: {
    mensagem:
      "O edital é um PDF escaneado (imagem): não dá para ler o texto dele aqui.",
    etapa: "leitura",
    temporario: false,
  },
  formato: {
    mensagem: "O arquivo do edital não é PDF (pode ser Word ou planilha).",
    etapa: "leitura",
    temporario: false,
  },
  sem_pdf_no_zip: {
    mensagem: "O arquivo do edital é um ZIP sem nenhum PDF dentro.",
    etapa: "leitura",
    temporario: false,
  },
};

// `motivo` é uma das chaves de MOTIVOS; a mensagem explica para a pessoa.
class ErroDocumentoIlegivel extends Error {
  constructor(motivo) {
    super(MOTIVOS[motivo].mensagem);
    this.name = "ErroDocumentoIlegivel";
    this.motivo = motivo;
    this.etapa = MOTIVOS[motivo].etapa;
    this.temporario = MOTIVOS[motivo].temporario;
  }
}

class ErroTempoEsgotado extends Error {}

function comecaCom(bytes, ...assinatura) {
  return assinatura.every((byte, indice) => bytes[indice] === byte);
}

const ehPdf = (bytes) => comecaCom(bytes, 0x25, 0x50, 0x44, 0x46); // %PDF
const ehZip = (bytes) => comecaCom(bytes, 0x50, 0x4b); // PK

// Baixa o arquivo, sem passar de `tamanhoMaximo` bytes. Devolve Uint8Array.
async function baixar(url, { tamanhoMaximo = TAMANHO_MAXIMO } = {}) {
  let resposta;

  try {
    resposta = await fetch(url, {
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DO_DOWNLOAD_MS),
    });
  } catch {
    throw new ErroDocumentoIlegivel("download");
  }

  if (!resposta.ok) throw new ErroDocumentoIlegivel("download");

  if (Number(resposta.headers.get("content-length")) > tamanhoMaximo) {
    await resposta.body?.cancel();
    throw new ErroDocumentoIlegivel("grande_demais");
  }

  // Lê em partes, para parar assim que passar do limite.
  const partes = [];
  let total = 0;

  try {
    for await (const parte of resposta.body ?? []) {
      total += parte.length;

      if (total > tamanhoMaximo) {
        throw new ErroDocumentoIlegivel("grande_demais");
      }

      partes.push(parte);
    }
  } catch (erro) {
    if (erro instanceof ErroDocumentoIlegivel) throw erro;
    throw new ErroDocumentoIlegivel("download");
  }

  return new Uint8Array(Buffer.concat(partes));
}

// O texto de cada página, lido pela worker thread. Lança Error se o PDF não
// abrir ou a leitura passar do tempo. Os bytes vão dentro de um objeto: no
// app, o Turbopack espalha o workerData num objeto novo ({ ...workerData }),
// e um Uint8Array espalhado vira { 0: ..., 1: ... }, que o leitor recusa.
function lerNaWorker(bytes, tempoMaximoMs) {
  return new Promise((resolver, rejeitar) => {
    const worker = new Worker(LEITOR_DE_PDF, { workerData: { bytes } });
    const prazo = setTimeout(() => {
      worker.terminate();
      rejeitar(new ErroTempoEsgotado("A leitura do PDF passou do tempo."));
    }, tempoMaximoMs);

    worker.once("message", (mensagem) => {
      clearTimeout(prazo);
      worker.terminate();

      if (mensagem.erro) rejeitar(new Error(mensagem.erro));
      else resolver(mensagem.paginas);
    });
    worker.once("error", (erro) => {
      clearTimeout(prazo);
      rejeitar(erro);
    });
  });
}

function caracteresDe(pagina) {
  return pagina.replace(/\s/g, "").length;
}

async function textoDasPaginas(bytes, tempoMaximoMs) {
  try {
    return await lerNaWorker(bytes, tempoMaximoMs);
  } catch (erro) {
    throw new ErroDocumentoIlegivel(
      erro instanceof ErroTempoEsgotado ? "tempo_esgotado" : "corrompido",
    );
  }
}

// O texto das páginas que eram imagem, pelo OCR. Devolve { paginas,
// paginasComOcr } (os números das páginas que ganharam texto), ou o texto
// como estava se o OCR não estiver instalado ou falhar.
async function comOcr(bytes, texto, { tempoMaximoMs, tempoMaximoDoOcrMs }) {
  const semOcr = { paginas: texto, paginasComOcr: [] };

  if (!(await ocr.disponivel())) return semOcr;

  let bytesComOcr;

  try {
    bytesComOcr = await ocr.aplicar(bytes, {
      tempoMaximoMs: tempoMaximoDoOcrMs,
    });
  } catch (erro) {
    if (erro instanceof ocr.ErroTempoDoOcr) {
      throw new ErroDocumentoIlegivel("escaneado_longo");
    }

    return semOcr;
  }

  const lido = await textoDasPaginas(bytesComOcr, tempoMaximoMs);

  if (lido.length !== texto.length) return semOcr;

  const paginasComOcr = [];
  const paginas = texto.map((original, indice) => {
    if (caracteresDe(lido[indice]) <= caracteresDe(original)) return original;

    paginasComOcr.push(indice + 1);

    return lido[indice];
  });

  return { paginas, paginasComOcr };
}

async function paginasDoPdf(bytes, { tempoMaximoMs, tempoMaximoDoOcrMs }) {
  const texto = await textoDasPaginas(bytes, tempoMaximoMs);
  const temImagem = texto.some(
    (pagina) => caracteresDe(pagina) < CARACTERES_DA_PAGINA_EM_IMAGEM,
  );
  const lido = temImagem
    ? await comOcr(bytes, texto, { tempoMaximoMs, tempoMaximoDoOcrMs })
    : { paginas: texto, paginasComOcr: [] };
  const caracteres = lido.paginas.reduce(
    (soma, pagina) => soma + caracteresDe(pagina),
    0,
  );

  if (caracteres < CARACTERES_POR_PAGINA_NO_MINIMO * lido.paginas.length) {
    throw new ErroDocumentoIlegivel("escaneado");
  }

  return lido;
}

// A ordem dos PDFs de um ZIP pelo nome (só o nome do arquivo, sem a
// pasta, sem acentos): o edital; depois o termo de referência e o aviso,
// que também trazem a habilitação; depois o resto; por último minuta,
// projeto, planilha e modelo, que não trazem.
function prioridadeDoNome(caminho) {
  const nome = caminho
    .split("/")
    .pop()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/minuta|projeto|planilha|modelo|prancha|orcamento|memorial/.test(nome)) {
    return 3;
  }

  if (/edital/.test(nome)) return 0;
  if (/termo de referencia|\btr\b|aviso/.test(nome)) return 1;

  return 2;
}

// O PDF do ZIP que mais parece o edital, pela prioridade do nome; no
// empate, o maior.
function pdfPrincipalDoZip(arquivos) {
  const pdfs = Object.entries(arquivos)
    .filter(
      ([nome, bytes]) => nome.toLowerCase().endsWith(".pdf") && ehPdf(bytes),
    )
    .sort(
      ([nomeA, bytesA], [nomeB, bytesB]) =>
        prioridadeDoNome(nomeA) - prioridadeDoNome(nomeB) ||
        bytesB.length - bytesA.length,
    );

  return pdfs[0] ?? null;
}

// Devolve { formato: "pdf" | "zip", arquivoNoZip, paginas, paginasComOcr }:
// paginas é o texto de cada página; paginasComOcr, os números das que eram
// imagem e foram lidas pelo OCR. arquivoNoZip é o nome do PDF lido dentro
// do ZIP.
async function extrairTexto(
  bytes,
  {
    tempoMaximoMs = TEMPO_MAXIMO_DA_LEITURA_MS,
    tempoMaximoDoOcrMs = TEMPO_MAXIMO_DO_OCR_MS,
  } = {},
) {
  const tempos = { tempoMaximoMs, tempoMaximoDoOcrMs };

  if (ehPdf(bytes)) {
    return {
      formato: "pdf",
      arquivoNoZip: null,
      ...(await paginasDoPdf(bytes, tempos)),
    };
  }

  if (!ehZip(bytes)) throw new ErroDocumentoIlegivel("formato");

  let arquivos;

  try {
    arquivos = unzipSync(bytes);
  } catch {
    throw new ErroDocumentoIlegivel("corrompido");
  }

  // Word (.docx) também é ZIP por dentro.
  if ("word/document.xml" in arquivos) {
    throw new ErroDocumentoIlegivel("formato");
  }

  const principal = pdfPrincipalDoZip(arquivos);

  if (principal === null) throw new ErroDocumentoIlegivel("sem_pdf_no_zip");

  const [nome, pdf] = principal;

  return {
    formato: "zip",
    arquivoNoZip: nome,
    ...(await paginasDoPdf(pdf, tempos)),
  };
}

exports.baixar = baixar;
exports.extrairTexto = extrairTexto;
exports.prioridadeDoNome = prioridadeDoNome;
exports.ErroDocumentoIlegivel = ErroDocumentoIlegivel;
// O motivo é temporário (pode dar certo tentando de novo)?
exports.ehTemporario = (motivo) => MOTIVOS[motivo]?.temporario === true;
