// OCR em português das páginas de um PDF que são só imagem (escaneadas),
// com o OCRmyPDF + Tesseract instalados na máquina do Shoyu (README). As
// páginas que já têm texto ficam como estão (--skip-text). Sem regra de
// negócio: quem decide quando usar é infra/documento.js.
const { spawn, execFile } = require("node:child_process");

class ErroTempoDoOcr extends Error {}

let disponibilidade = null;

function rodar(comando, argumentos) {
  return new Promise((resolver) => {
    execFile(comando, argumentos, (erro, saida) =>
      resolver(erro ? null : String(saida)),
    );
  });
}

// O ocrmypdf e o português do Tesseract estão instalados? Confere uma vez.
function disponivel() {
  disponibilidade ??= (async () => {
    const versao = await rodar("ocrmypdf", ["--version"]);
    const linguas = await rodar("tesseract", ["--list-langs"]);

    return versao !== null && /^por$/m.test(linguas ?? "");
  })();

  return disponibilidade;
}

// O PDF com a camada de texto do OCR nas páginas que eram só imagem.
// Lança ErroTempoDoOcr se passar de `tempoMaximoMs`, ou Error se o
// ocrmypdf falhar.
function aplicar(bytes, { tempoMaximoMs }) {
  return new Promise((resolver, rejeitar) => {
    const processo = spawn(
      "ocrmypdf",
      [
        "--quiet",
        "--language",
        "por",
        "--skip-text",
        "--optimize",
        "0",
        "--output-type",
        "pdf",
        // Metade dos núcleos, no máximo 2: o servidor segue atendendo.
        "--jobs",
        "2",
        "-",
        "-",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const saida = [];
    const erros = [];
    const prazo = setTimeout(() => {
      processo.kill("SIGKILL");
      rejeitar(new ErroTempoDoOcr("O OCR passou do tempo."));
    }, tempoMaximoMs);

    processo.stdout.on("data", (parte) => saida.push(parte));
    processo.stderr.on("data", (parte) => erros.push(parte));
    processo.on("error", (erro) => {
      clearTimeout(prazo);
      rejeitar(erro);
    });
    processo.on("close", (codigo) => {
      clearTimeout(prazo);

      if (codigo === 0) {
        resolver(new Uint8Array(Buffer.concat(saida)));
      } else {
        rejeitar(
          new Error(
            `O ocrmypdf terminou com o código ${codigo}: ${Buffer.concat(erros).toString().slice(0, 300)}`,
          ),
        );
      }
    });
    // O processo morto pelo prazo fecha a entrada antes do fim.
    processo.stdin.on("error", () => {});
    processo.stdin.end(Buffer.from(bytes));
  });
}

exports.disponivel = disponivel;
exports.aplicar = aplicar;
exports.ErroTempoDoOcr = ErroTempoDoOcr;
