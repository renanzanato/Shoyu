// No app, o Turbopack (Next 16) troca `new Worker(arquivo, opcoes)` pelo
// createWorker dele, que espalha o workerData num objeto novo para juntar os
// globais que repassa à worker:
//   workerData: { ...workerData, __turbopack_globals__: {...} }
// Um Uint8Array espalhado vira { 0: ..., 1: ... }, e o leitor de PDF recusava
// todo edital com "O PDF do edital está com defeito". Este teste imita esse
// embrulho; os outros testes rodam em Node puro e não pegavam o problema.
jest.mock("node:worker_threads", () => {
  const real = jest.requireActual("node:worker_threads");

  class WorkerDoTurbopack extends real.Worker {
    constructor(arquivo, opcoes) {
      const workerData = opcoes?.workerData || {};

      super(arquivo, {
        ...opcoes,
        workerData: {
          ...(typeof workerData === "object" ? workerData : {}),
          __turbopack_globals__: {},
        },
      });
    }
  }

  return { ...real, Worker: WorkerDoTurbopack };
});

const documento = require("../../../infra/documento.js");
const { criarPdf } = require("../../fixtures/pdf.js");

const CLAUSULA =
  "A empresa deverá apresentar os documentos de habilitação exigidos neste edital, no prazo fixado pelo agente de contratação. " +
  "A falta de qualquer documento leva à inabilitação da licitante, sem prejuízo das sanções previstas em lei.";

test("lê o PDF mesmo com o workerData embrulhado pelo Turbopack", async () => {
  const paginas = [`EDITAL DE PREGÃO 12/2026\n${CLAUSULA}`];

  expect(await documento.extrairTexto(criarPdf(paginas))).toEqual({
    formato: "pdf",
    arquivoNoZip: null,
    paginas,
    paginasComOcr: [],
  });
});
