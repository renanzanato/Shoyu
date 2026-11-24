// As regras de texto da interface, conferidas no código-fonte de tudo o que
// vai para a tela (pages, components, models e estilos). Página nova entra
// sozinha: não precisa repetir estas checagens no teste dela.
const fs = require("node:fs");
const path = require("node:path");

const PASTAS = ["pages", "components", "models", "styles", "public/css"];
const EXTENSOES = new Set([".js", ".css"]);
// Sai do ar na issue #15; até lá, só redireciona.
const PROTOTIPO = path.join("pages", "prototipo");

function arquivos() {
  return PASTAS.flatMap((pasta) =>
    fs
      .readdirSync(pasta, { recursive: true })
      .map((arquivo) => path.join(pasta, arquivo))
      .filter((arquivo) => EXTENSOES.has(path.extname(arquivo))),
  );
}

// Cada regra: o padrão proibido e a quais arquivos vale.
const REGRAS = [
  {
    nome: "sem emoji",
    // Pictogramas, símbolos (inclui o visto) e o seletor que vira emoji.
    padrao: /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u,
    vale: () => true,
  },
  {
    nome: '"o Shoyu", nunca "a Shoyu"',
    padrao: /\ba Shoyu\b/i,
    vale: () => true,
  },
  {
    nome: 'sem link vazio (href="#")',
    padrao: /href="#"/,
    vale: (arquivo) => arquivo.endsWith(".js"),
  },
  {
    nome: "sem link para /prototipo",
    padrao: /["'`]\/prototipo/,
    vale: (arquivo) =>
      arquivo.endsWith(".js") && !arquivo.startsWith(PROTOTIPO),
  },
];

describe.each(REGRAS)("$nome", ({ padrao, vale }) => {
  test("em nenhum arquivo da interface", () => {
    const violacoes = arquivos()
      .filter(vale)
      .flatMap((arquivo) =>
        fs
          .readFileSync(arquivo, "utf8")
          .split("\n")
          .map((linha, indice) => ({
            arquivo,
            linha: indice + 1,
            texto: linha,
          }))
          .filter(({ texto }) => padrao.test(texto))
          .map(
            ({ arquivo, linha, texto }) =>
              `${arquivo}:${linha}: ${texto.trim()}`,
          ),
      );

    expect(violacoes).toEqual([]);
  });
});

test("a varredura enxerga as páginas e os componentes", () => {
  const lista = arquivos();

  expect(lista).toContain(path.join("pages", "index.js"));
  expect(lista).toContain(path.join("components", "Landing.js"));
  expect(lista).toContain(path.join("public", "css", "landing.css"));
});
