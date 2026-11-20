// Roda numa worker thread (ver infra/documento.js): tira o texto de cada
// página de um PDF sem travar o servidor enquanto isso. Recebe os bytes do
// PDF em workerData.bytes e devolve { paginas } ou { erro }.
const { parentPort, workerData } = require("node:worker_threads");
const { extractText, getDocumentProxy } = require("unpdf");

async function ler() {
  try {
    const pdf = await getDocumentProxy(workerData.bytes);
    const { text } = await extractText(pdf, { mergePages: false });

    parentPort.postMessage({ paginas: text });
  } catch (erro) {
    parentPort.postMessage({ erro: erro.message });
  }
}

ler();
