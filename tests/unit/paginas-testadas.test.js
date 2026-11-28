// Toda página e rota da API tem teste de integração: algum teste em
// tests/integration importa o arquivo (`from "pages/..."`). Página nova
// sem teste falha aqui, mesmo que a revisão não rode.
const fs = require("node:fs");
const path = require("node:path");

// Testadas de outro jeito, sem importar o arquivo.
const EXCECOES = {
  // Só texto fixo, sem dados nem desvio.
  "pages/404.js": "estática",
  // Chamada pelo HTTP em tests/integration/api/v1/status/get.test.js.
  "pages/api/v1/status/index.js": "testada pelo HTTP",
};

function arquivos(pasta) {
  return fs
    .readdirSync(pasta, { recursive: true })
    .map((arquivo) => path.posix.join(pasta, arquivo.split(path.sep).join("/")))
    .filter((arquivo) => arquivo.endsWith(".js"));
}

// O _app e o _document não são rotas: envolvem as páginas.
const NAO_SAO_ROTAS = ["pages/_app.js", "pages/_document.js"];

function paginas() {
  return arquivos("pages").filter(
    (arquivo) => !NAO_SAO_ROTAS.includes(arquivo),
  );
}

function importadasPelosTestes() {
  const importadas = new Set();

  for (const teste of arquivos("tests/integration")) {
    const codigo = fs.readFileSync(teste, "utf8");

    for (const [, destino] of codigo.matchAll(
      /from\s+["'](pages\/[^"']+)["']/g,
    )) {
      importadas.add(destino);
    }
  }

  return importadas;
}

test("a varredura enxerga as páginas e os imports dos testes", () => {
  expect(paginas()).toEqual(
    expect.arrayContaining(["pages/app.js", "pages/editais/[id].js"]),
  );
  expect([...importadasPelosTestes()]).toEqual(
    expect.arrayContaining(["pages/app.js", "pages/api/v1/sessao.js"]),
  );
});

test("as exceções e o que não é rota ainda existem", () => {
  expect(
    [...Object.keys(EXCECOES), ...NAO_SAO_ROTAS].filter(
      (arquivo) => !fs.existsSync(arquivo),
    ),
  ).toEqual([]);
});

test("toda página e rota da API é importada por um teste de integração", () => {
  const importadas = importadasPelosTestes();

  // Falta o teste: crie em tests/integration/pages/ ou tests/integration/api/.
  expect(
    paginas().filter(
      (arquivo) => !importadas.has(arquivo) && !EXCECOES[arquivo],
    ),
  ).toEqual([]);
});
