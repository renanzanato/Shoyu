// Toda página do Shoyu carrega só o visual unificado: tokens.css e a folha
// dela em public/css/ (ESTILOS_DAS_PAGINAS em pages/_document.js). Nenhuma
// folha entra pelo _app.js, que vale para todas as páginas: a utilitária
// antiga (styles/globais.css) saiu na issue #15.
const fs = require("node:fs");
const path = require("node:path");
const { ESTILOS_DAS_PAGINAS } = require("pages/_document.js");
const { PAGINAS_OFICIAIS } = require("tests/e2e/paginas-oficiais.js");

// Endereços antigos que só redirecionam no servidor: não mostram nada.
const SO_REDIRECIONAM = ["/documentos"];

// As páginas, com a rota: pages/editais/[id].js vira /editais/[id].
function paginas() {
  return fs
    .readdirSync("pages", { recursive: true })
    .map((arquivo) => arquivo.split(path.sep).join("/"))
    .filter(
      (arquivo) =>
        arquivo.endsWith(".js") &&
        !arquivo.startsWith("api/") &&
        !["_app.js", "_document.js"].includes(arquivo),
    )
    .map((arquivo) => ({
      arquivo: `pages/${arquivo}`,
      rota: `/${arquivo.replace(/\.js$/, "")}`.replace(/\/index$/, "") || "/",
    }));
}

test("a varredura enxerga as páginas", () => {
  expect(paginas().map(({ rota }) => rota)).toEqual(
    expect.arrayContaining(["/", "/app", "/editais/[id]", "/documentos"]),
  );
});

test("toda página que mostra algo tem a folha dela no visual unificado", () => {
  const queMostram = paginas().filter(
    ({ rota }) => !SO_REDIRECIONAM.includes(rota),
  );

  // Fora do mapa: falta a linha em ESTILOS_DAS_PAGINAS (pages/_document.js).
  expect(
    queMostram
      .filter(({ rota }) => !ESTILOS_DAS_PAGINAS[rota])
      .map(({ rota }) => rota),
  ).toEqual([]);
  // No mapa, mas sem o arquivo em public/css/.
  expect(
    queMostram
      .map(({ rota }) => `public/css/${ESTILOS_DAS_PAGINAS[rota]}.css`)
      .filter((folha) => !fs.existsSync(folha)),
  ).toEqual([]);
});

test("as que só redirecionam não mostram nada", () => {
  const redirecionam = paginas().filter(({ rota }) =>
    SO_REDIRECIONAM.includes(rota),
  );
  expect(redirecionam.map(({ rota }) => rota)).toEqual(SO_REDIRECIONAM);

  for (const { arquivo } of redirecionam) {
    const codigo = fs.readFileSync(arquivo, "utf8");
    expect(codigo).toMatch(/redirect:/);
    expect(codigo).toMatch(/return null;/);
  }
});

// fotos.js fotografa toda página do visual unificado, para comparar antes e
// depois de mexer no CSS.
test("toda rota do visual unificado está em tests/e2e/paginas-oficiais.js", () => {
  const fotografadas = new Set(PAGINAS_OFICIAIS.map(({ rota }) => rota));

  expect(
    Object.keys(ESTILOS_DAS_PAGINAS).filter((rota) => !fotografadas.has(rota)),
  ).toEqual([]);
});

test("nenhuma folha de estilos entra pelo _app.js", () => {
  const app = fs.readFileSync("pages/_app.js", "utf8");

  expect(app).not.toMatch(/import\s+["'][^"']+\.css["']/);
  expect(fs.existsSync("styles")).toBe(false);
});
