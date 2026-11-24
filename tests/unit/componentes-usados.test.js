// Todo componente entra em alguma página: um componente que só os testes
// importam é código morto, e mexer nele não muda nada na tela.
const fs = require("node:fs");
const path = require("node:path");
const { alcancados } = require("tests/importados.js");

// Os que ainda estão fora, da interface antiga. A issue #15 apaga cada um e
// o tira daqui; ficar sobrando também falha.
const SEM_PAGINA = [
  "components/AcompanharEmpresa.js",
  "components/CertidoesDaEmpresa.js",
  "components/Conta.js",
  "components/ListaDeEditais.js",
];

function arquivosJs(pasta) {
  return fs
    .readdirSync(pasta, { recursive: true })
    .filter((arquivo) => arquivo.endsWith(".js"))
    .map((arquivo) =>
      path.posix.join(pasta, arquivo.split(path.sep).join("/")),
    );
}

test("a varredura segue os imports relativos e os de components/", () => {
  // A página importa os de components/; o BotoesDeEntrar importa
  // "./Autenticacao.js".
  expect(alcancados(["pages/entrar.js"])).toContain(
    "components/BotoesDeEntrar.js",
  );
  expect(alcancados(["components/BotoesDeEntrar.js"])).toContain(
    "components/Autenticacao.js",
  );
});

test("todo componente é importado por alguma página", () => {
  const usados = new Set(alcancados(arquivosJs("pages")));

  const fora = arquivosJs("components")
    .filter((arquivo) => !usados.has(arquivo))
    .sort();

  expect(fora).toEqual(SEM_PAGINA);
});
