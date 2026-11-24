// A folha antiga (styles/globais.css) entra pelo _app.js em todas as
// páginas, inclusive nas do visual unificado (ESTILOS_DAS_PAGINAS em
// pages/_document.js). Uma classe do visual novo com o mesmo nome de uma
// classe da antiga herda as regras dela sem ninguém ver. Este teste some
// com a folha antiga (issue #15).
const fs = require("node:fs");
const path = require("node:path");
const { ESTILOS_DAS_PAGINAS } = require("pages/_document.js");

// Colisões que já estavam no ar, ainda usadas pelas páginas antigas. Cada
// uma sai daqui quando a colisão some; ficar sobrando também falha.
const CONHECIDAS = {
  "components/painel/Editais.js": ["card", "fora-das-novas"],
};

function classesDaFolhaAntiga() {
  const css = fs
    .readFileSync("styles/globais.css", "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const classes = new Set();

  // Só os seletores (o que vem antes de cada "{"), não as declarações.
  for (const [, seletor] of css.matchAll(/(?:^|[{}])([^{}]*)\{/g)) {
    for (const [, classe] of seletor.matchAll(/\.([a-zA-Z_][\w-]*)/g)) {
      classes.add(classe);
    }
  }

  return classes;
}

function arquivoDaRota(rota) {
  return rota === "/" ? "pages/index.js" : `pages${rota}.js`;
}

// As páginas do visual novo e os componentes que elas importam, seguindo
// os imports de components/ até o fim.
function arquivosDoVisualNovo() {
  const vistos = new Set();

  function seguir(arquivo) {
    if (vistos.has(arquivo)) return;
    vistos.add(arquivo);

    const codigo = fs.readFileSync(arquivo, "utf8");
    for (const [, importado] of codigo.matchAll(
      /from\s+["'](components\/[^"']+)["']/g,
    )) {
      seguir(importado);
    }
  }

  Object.keys(ESTILOS_DAS_PAGINAS).map(arquivoDaRota).forEach(seguir);

  return [...vistos];
}

// As classes escritas nos className do arquivo: os textos entre aspas ou
// crases, sem as partes ${...}.
function classesUsadas(arquivo) {
  const codigo = fs.readFileSync(arquivo, "utf8");
  const classes = new Set();

  for (const [, valor] of codigo.matchAll(
    /className=(\{`[^`]*`\}|"[^"]*"|\{[^}]*\})/g,
  )) {
    for (const [, texto] of valor.matchAll(/["`]([^"`]*)["`]/g)) {
      texto
        .replace(/\$\{[^}]*\}/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .forEach((classe) => classes.add(classe));
    }
  }

  return classes;
}

test("a varredura enxerga as páginas do visual novo e os componentes delas", () => {
  const arquivos = arquivosDoVisualNovo();

  expect(arquivos).toContain("pages/app.js");
  expect(arquivos).toContain("pages/documentos/como-obter/[tipo].js");
  expect(arquivos).toContain("components/painel/Documentos.js");
  expect(arquivos).toContain("components/Landing.js");
  expect(classesDaFolhaAntiga()).toContain("botao");
  expect(classesUsadas("components/painel/Documentos.js")).toContain(
    "form-de-envio",
  );
});

test("o visual novo não usa classe com nome de classe da folha antiga", () => {
  const antigas = classesDaFolhaAntiga();

  const colisoes = Object.fromEntries(
    arquivosDoVisualNovo()
      .map((arquivo) => [
        arquivo,
        [...classesUsadas(arquivo)].filter((classe) => antigas.has(classe)),
      ])
      .filter(([, classes]) => classes.length > 0)
      .map(([arquivo, classes]) => [path.normalize(arquivo), classes.sort()]),
  );

  expect(colisoes).toEqual(CONHECIDAS);
});
