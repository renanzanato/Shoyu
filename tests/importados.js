// Os arquivos que um conjunto de arquivos usa, seguindo os imports até o
// fim. `alcancados` segue só os de components/ (pelo caminho da raiz,
// "components/X.js", ou relativo, "./X.js"): guarda
// componentes-usados. `modulosAlcancados` segue também models/, infra/ e
// config/, com import e require: guarda codigo-do-navegador.
const fs = require("node:fs");
const path = require("node:path");

// Os componentes que o arquivo importa, com o caminho a partir da raiz.
function importados(arquivo) {
  const codigo = fs.readFileSync(arquivo, "utf8");

  return [...codigo.matchAll(/from\s+["']([^"']+)["']/g)]
    .map(([, destino]) =>
      destino.startsWith(".")
        ? path.posix.join(path.posix.dirname(arquivo), destino)
        : destino,
    )
    .filter((destino) => destino.startsWith("components/"));
}

// As entradas e tudo de components/ que elas alcançam.
function alcancados(entradas) {
  const vistos = new Set();

  function seguir(arquivo) {
    if (vistos.has(arquivo)) return;
    vistos.add(arquivo);
    importados(arquivo).forEach(seguir);
  }

  entradas.forEach(seguir);

  return [...vistos];
}

const DO_PROJETO = /^(components|models|infra|config)\//;

// Os arquivos do projeto que o arquivo importa (import ou require), com o
// caminho a partir da raiz.
function modulosImportados(arquivo) {
  const codigo = fs.readFileSync(arquivo, "utf8");

  return (
    [...codigo.matchAll(/(?:from\s+|require\(\s*)["']([^"']+)["']/g)]
      .map(([, destino]) =>
        destino.startsWith(".")
          ? path.posix.join(path.posix.dirname(arquivo), destino)
          : destino,
      )
      .filter((destino) => DO_PROJETO.test(destino))
      // require("./filtro") é o mesmo arquivo que "./filtro.js".
      .map((destino) =>
        path.posix.extname(destino) ? destino : `${destino}.js`,
      )
  );
}

// { arquivo: quem o importou primeiro } de tudo que as entradas alcançam
// (as entradas com null).
function modulosAlcancados(entradas) {
  const vistos = new Map();

  function seguir(arquivo, quem) {
    if (vistos.has(arquivo)) return;
    vistos.set(arquivo, quem);
    if (arquivo.endsWith(".js")) {
      modulosImportados(arquivo).forEach((destino) => seguir(destino, arquivo));
    }
  }

  entradas.forEach((entrada) => seguir(entrada, null));

  return Object.fromEntries(vistos);
}

module.exports = { alcancados, modulosAlcancados };
