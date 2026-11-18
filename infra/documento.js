// Baixa um arquivo de edital do PNCP e tira o texto dele, página por página.
// Sem regra de negócio: o que fazer com o texto fica em models/exigencias.js.
// Lê PDF, direto ou dentro de ZIP; o resto (Word, planilha, PDF escaneado)
// vira ErroDocumentoIlegivel com o motivo, nunca texto vazio.
// Ver docs/exigencias-do-edital-em-pdf.md.
const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { unzipSync } = require("fflate");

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

const MOTIVOS = {
  download: "Não deu para baixar o arquivo do edital.",
  grande_demais: "O arquivo do edital é grande demais para ler aqui.",
  escaneado:
    "O edital é um PDF escaneado (imagem): não dá para ler o texto dele aqui.",
  corrompido: "O PDF do edital está com defeito e não abriu.",
  formato: "O arquivo do edital não é PDF (pode ser Word ou planilha).",
  sem_pdf_no_zip: "O arquivo do edital é um ZIP sem nenhum PDF dentro.",
};

// `motivo` é uma das chaves de MOTIVOS; a mensagem explica para a pessoa.
class ErroDocumentoIlegivel extends Error {
  constructor(motivo) {
    super(MOTIVOS[motivo]);
    this.name = "ErroDocumentoIlegivel";
    this.motivo = motivo;
  }
}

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
// abrir ou a leitura passar do tempo.
function lerNaWorker(bytes) {
  return new Promise((resolver, rejeitar) => {
    const worker = new Worker(LEITOR_DE_PDF, { workerData: bytes });
    const prazo = setTimeout(() => {
      worker.terminate();
      rejeitar(new Error("A leitura do PDF passou do tempo."));
    }, TEMPO_MAXIMO_DA_LEITURA_MS);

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

async function paginasDoPdf(bytes) {
  let texto;

  try {
    texto = await lerNaWorker(bytes);
  } catch {
    throw new ErroDocumentoIlegivel("corrompido");
  }

  const caracteres = texto.join("").replace(/\s/g, "").length;

  if (caracteres < CARACTERES_POR_PAGINA_NO_MINIMO * texto.length) {
    throw new ErroDocumentoIlegivel("escaneado");
  }

  return texto;
}

// O PDF do ZIP que mais parece o edital: o que tem "edital" no nome, e entre
// vários, o maior.
function pdfPrincipalDoZip(arquivos) {
  const pdfs = Object.entries(arquivos)
    .filter(
      ([nome, bytes]) => nome.toLowerCase().endsWith(".pdf") && ehPdf(bytes),
    )
    .sort(([nomeA, bytesA], [nomeB, bytesB]) => {
      const editalA = /edital/i.test(nomeA) ? 0 : 1;
      const editalB = /edital/i.test(nomeB) ? 0 : 1;

      return editalA - editalB || bytesB.length - bytesA.length;
    });

  return pdfs[0] ?? null;
}

// Devolve { formato: "pdf" | "zip", arquivoNoZip, paginas }: paginas é o
// texto de cada página. arquivoNoZip é o nome do PDF lido dentro do ZIP.
async function extrairTexto(bytes) {
  if (ehPdf(bytes)) {
    return {
      formato: "pdf",
      arquivoNoZip: null,
      paginas: await paginasDoPdf(bytes),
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
    paginas: await paginasDoPdf(pdf),
  };
}

exports.baixar = baixar;
exports.extrairTexto = extrairTexto;
exports.ErroDocumentoIlegivel = ErroDocumentoIlegivel;
