// O que roda no navegador (components/ e os models que eles importam) não
// pode alcançar infra/: banco, IA, Infosimples, cookies. Vale mesmo de
// longe: models/exigencias.js e models/empresa-do-usuario.js importam o banco
// (por isso o painel usa models/prontidao.js). Quando falhar, leve a parte
// pura para um model sem infra/, como models/prontidao.js.
const fs = require("node:fs");
const path = require("node:path");
const { modulosAlcancados } = require("tests/importados.js");

function componentes() {
  return fs
    .readdirSync("components", { recursive: true })
    .filter((arquivo) => arquivo.endsWith(".js"))
    .map((arquivo) =>
      path.posix.join("components", arquivo.split(path.sep).join("/")),
    );
}

// O caminho de import até o arquivo: "components/A.js → models/b.js → ...".
function caminho(alcancados, arquivo) {
  const passos = [];
  for (let atual = arquivo; atual; atual = alcancados[atual]) {
    passos.unshift(atual);
  }
  return passos.join(" → ");
}

test("a varredura segue import e require, até o fim", () => {
  expect(Object.keys(modulosAlcancados(["models/exigencias.js"]))).toEqual(
    expect.arrayContaining(["infra/database.js", "infra/ia.js"]),
  );
  expect(
    Object.keys(modulosAlcancados(["models/empresa-do-usuario.js"])),
  ).toEqual(
    expect.arrayContaining(["infra/database.js", "infra/infosimples.js"]),
  );
  expect(Object.keys(modulosAlcancados(componentes()))).toEqual(
    expect.arrayContaining([
      "models/prontidao.js",
      "models/cliente.js",
      "models/apresentacao.js",
      "models/painel.js",
    ]),
  );
});

test("nada que roda no navegador alcança infra/", () => {
  const alcancados = modulosAlcancados(componentes());

  const doServidor = Object.keys(alcancados)
    .filter((arquivo) => arquivo.startsWith("infra/"))
    .map((arquivo) => caminho(alcancados, arquivo));

  expect(doServidor).toEqual([]);
});
