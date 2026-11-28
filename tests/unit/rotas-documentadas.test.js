// Toda página e rota da API aparece no README.md ou em docs/*.md, para o
// README continuar sendo o mapa do que o Shoyu faz. O parâmetro pode ter
// outro nome no texto: /editais/[id] casa com /editais/<id> e
// /funil/[id] com /funil/<edital_id>.
const fs = require("node:fs");
const path = require("node:path");

// Sem endereço próprio a documentar.
const FORA = ["_app.js", "_document.js", "404.js"];

function rotas() {
  return fs
    .readdirSync("pages", { recursive: true })
    .map((arquivo) => arquivo.split(path.sep).join("/"))
    .filter((arquivo) => arquivo.endsWith(".js") && !FORA.includes(arquivo))
    .map(
      (arquivo) =>
        `/${arquivo.replace(/\.js$/, "")}`.replace(/\/index$/, "") || "/",
    );
}

function arquivosDaDocumentacao() {
  const docs = fs
    .readdirSync("docs", { recursive: true })
    .map((arquivo) => path.join("docs", arquivo).split(path.sep).join("/"))
    .filter((arquivo) => arquivo.endsWith(".md"));

  return ["README.md", ...docs];
}

function textoDaDocumentacao() {
  return arquivosDaDocumentacao()
    .map((arquivo) => fs.readFileSync(arquivo, "utf8"))
    .join("\n");
}

// A rota inteira, sem continuar em outra mais longa (/api/v1/minha-empresa
// não vale por /api/v1/minha-empresa/funil) nem num arquivo (/documentos.js).
function padrao(rota) {
  if (rota === "/") return /`\/`/;

  const partes = rota
    .split(/\[[^\]]+\]/)
    .map((parte) => parte.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

  return new RegExp(`${partes.join("<[^>]+>")}(?![\\w/<-]|\\.\\w)`);
}

function semDocumentacao(texto) {
  return rotas().filter((rota) => !padrao(rota).test(texto));
}

test("a varredura enxerga as rotas e a documentação", () => {
  expect(rotas()).toEqual(
    expect.arrayContaining(["/", "/app", "/editais/[id]", "/api/v1/status"]),
  );
  // O README e os .md de doc/, inclusive em subpastas.
  expect(arquivosDaDocumentacao()).toEqual(
    expect.arrayContaining([
      "README.md",
      "docs/login.md",
      "docs/adr/0001-rotas-e-fronteira-publica.md",
    ]),
  );
});

test("o que fica de fora existe em pages/", () => {
  expect(FORA.filter((arquivo) => !fs.existsSync(`pages/${arquivo}`))).toEqual(
    [],
  );
});

test("o padrão exige a rota inteira", () => {
  expect(padrao("/").test("a Home (`/`)")).toBe(true);
  expect(padrao("/").test("`/app`")).toBe(false);
  expect(
    padrao("/api/v1/minha-empresa").test("`/api/v1/minha-empresa/funil`"),
  ).toBe(false);
  expect(padrao("/documentos").test("`pages/documentos.js`")).toBe(false);
  expect(
    padrao("/editais/[id]/proposta").test("`/editais/<id>/proposta`"),
  ).toBe(true);
  expect(
    padrao("/api/v1/minha-empresa/funil/[id]").test(
      "`/api/v1/minha-empresa/funil/<edital_id>`",
    ),
  ).toBe(true);
});

test("toda rota aparece no README.md ou em docs/", () => {
  // Falta a linha: descreva a rota na seção certa do README.md.
  expect(semDocumentacao(textoDaDocumentacao())).toEqual([]);
});
