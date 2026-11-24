// Todo model entra em alguma página, rota da API ou script: um model que só
// os testes importam é código morto, e mexer nele não muda nada no Shoyu.
// A mesma ideia de componentes-usados, para models/.
const fs = require("node:fs");
const path = require("node:path");
const { modulosAlcancados } = require("tests/importados.js");

// Os .js e .mjs da pasta, com o caminho a partir da raiz.
function arquivos(pasta) {
  return fs
    .readdirSync(pasta, { recursive: true })
    .map((arquivo) => path.posix.join(pasta, arquivo.split(path.sep).join("/")))
    .filter((arquivo) => /\.m?js$/.test(arquivo));
}

// Por onde o Shoyu roda: as páginas (com a API), os scripts de infra e os
// de docs/ (as ferramentas de qualidade do feed e de leitura).
function entradas() {
  return [
    ...arquivos("pages"),
    ...arquivos("infra/scripts"),
    ...arquivos("docs"),
  ];
}

test("a varredura segue das páginas e dos scripts até os models", () => {
  const alcancados = Object.keys(modulosAlcancados(entradas()));

  expect(alcancados).toEqual(
    expect.arrayContaining(["models/painel.js", "models/coleta.js"]),
  );
});

test("todo model é usado fora dos testes", () => {
  const alcancados = new Set(Object.keys(modulosAlcancados(entradas())));

  const semUso = arquivos("models").filter((model) => !alcancados.has(model));

  expect(semUso).toEqual([]);
});
