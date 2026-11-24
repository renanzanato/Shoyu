// Os componentes que um conjunto de arquivos usa: segue os imports de
// components/ (pelo caminho da raiz, "components/X.js", ou relativo,
// "./X.js") até o fim. Usado pelas guardas de tests/unit
// (estilos-legados e componentes-usados).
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

module.exports = { alcancados };
