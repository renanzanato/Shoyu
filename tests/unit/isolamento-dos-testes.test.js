// Os testes de integração, E2E e a configuração deles não podem apontar para
// a porta, o banco ou o .env de desenvolvimento (issue #29). Sem esta guarda,
// um fetch("http://localhost:3000/...") novo passa silenciosamente quando o
// `npm run dev` está no ar, disputando ou alterando o banco `shoyu`.
const fs = require("node:fs");
const path = require("node:path");

const PASTAS = ["tests/integration", "tests/e2e"];
const ARQUIVOS_FIXOS = [
  "jest.config.js",
  "playwright.config.js",
  "tests/global-setup.js",
];
const EXTENSOES = new Set([".js", ".mjs", ".cjs"]);

function arquivos() {
  const dasPastas = PASTAS.flatMap((pasta) =>
    fs
      .readdirSync(pasta, { recursive: true })
      .map((arquivo) => path.join(pasta, arquivo))
      .filter((arquivo) => EXTENSOES.has(path.extname(arquivo))),
  );

  return [...ARQUIVOS_FIXOS, ...dasPastas];
}

const REGRAS = [
  {
    nome: "sem localhost:3000 fixo (use urlDeTeste())",
    padrao: /\blocalhost:3000\b/,
  },
  {
    nome: "sem npm run migrations:up do desenvolvimento (use globalSetup ou migrations:up:teste)",
    padrao: /\bmigrations:up(?!:teste)\b/,
  },
  {
    nome: "sem carregar .env.development direto (use aplicarAmbienteDeTeste())",
    padrao: /loadEnvFile\s*\([^)]*\.env\.development/,
  },
];

describe.each(REGRAS)("$nome", ({ padrao }) => {
  test("em nenhum arquivo de integração, E2E ou configuração de teste", () => {
    const violacoes = arquivos().flatMap((arquivo) =>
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
          ({ arquivo, linha, texto }) => `${arquivo}:${linha}: ${texto.trim()}`,
        ),
    );

    expect(violacoes).toEqual([]);
  });
});

test("a varredura enxerga os testes de integração, E2E e as configurações", () => {
  const lista = arquivos();

  expect(lista).toEqual(
    expect.arrayContaining([
      "jest.config.js",
      "playwright.config.js",
      path.join("tests", "global-setup.js"),
      path.join("tests", "integration", "api", "v1", "status", "get.test.js"),
      path.join("tests", "e2e", "busca.spec.js"),
    ]),
  );
});
