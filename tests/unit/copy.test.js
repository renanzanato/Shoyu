// As regras de texto da interface, conferidas no código-fonte de tudo o que
// vai para a tela (pages, components, models e estilos). Página nova entra
// sozinha: não precisa repetir estas checagens no teste dela. Os termos são
// os do GLOSSARY.md.
const fs = require("node:fs");
const path = require("node:path");

const PASTAS = ["pages", "components", "models", "public/css"];
const EXTENSOES = new Set([".js", ".css"]);
// O que a tela mostra: páginas e componentes (os models também têm
// comentários sobre o pipeline da coleta, que não é termo de tela).
function daTela(arquivo) {
  return (
    arquivo.endsWith(".js") &&
    (arquivo.startsWith(`pages${path.sep}`) ||
      arquivo.startsWith(`components${path.sep}`))
  );
}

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
    nome: '"o Shoyu" (do, no, pelo, ao), nunca "a Shoyu" (da, na, pela, à)',
    padrao: /(^|[^\p{L}])(a|à|da|na|pela)\s+Shoyu\b/iu,
    vale: () => true,
  },
  {
    nome: 'sem link vazio (href="#")',
    padrao: /href="#"/,
    vale: (arquivo) => arquivo.endsWith(".js"),
  },
  {
    nome: "sem link para /prototipo (saiu do ar na issue #15)",
    padrao: /\/prototipo\b/,
    vale: (arquivo) => arquivo.endsWith(".js"),
  },
  {
    nome: 'Oportunidades e Funil, nunca "pipeline"',
    padrao: /\bpipeline\b/i,
    vale: daTela,
  },
  {
    nome: 'Prontidão, nunca "aptidão" nem "apta"',
    padrao: /\b(aptid[aã]o|apt[ao]s?)\b/i,
    vale: daTela,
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
  // As regras do glossário valem só para o que a tela mostra.
  expect(lista.filter(daTela)).toEqual(
    expect.arrayContaining([
      path.join("pages", "index.js"),
      path.join("components", "Landing.js"),
    ]),
  );
  expect(lista.filter(daTela)).not.toContain(path.join("models", "painel.js"));
});
