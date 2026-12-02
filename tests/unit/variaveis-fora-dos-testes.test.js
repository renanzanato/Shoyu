// Toda variável do .env.development.example sai do ambiente antes de cada
// teste (tests/sem-ia-de-verdade.js), senão um teste usa a chave de verdade
// do desenvolvimento: gasta, fala com o serviço ou abre o cofre. Variável
// nova entra lá ou aqui, nas que os testes usam como estão.
const fs = require("node:fs");

// Os testes precisam delas como estão no desenvolvimento.
const USADAS_PELOS_TESTES = [
  "POSTGRES_HOST",
  "POSTGRES_PORT",
  "POSTGRES_USER",
  "POSTGRES_DB",
  "POSTGRES_PASSWORD",
  "DATABASE_URL",
  "CRON_SECRET",
];

// As variáveis declaradas (as comentadas, como # CERTIDOES_POR_DIA, não).
function declaradas(texto) {
  return [...texto.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)].map(([, nome]) => nome);
}

function apagadas(texto) {
  return [...texto.matchAll(/delete process\.env\.([A-Z][A-Z0-9_]*)/g)].map(
    ([, nome]) => nome,
  );
}

const EXEMPLO = fs.readFileSync(".env.development.example", "utf8");
const SETUP = fs.readFileSync("tests/sem-ia-de-verdade.js", "utf8");

test("a varredura enxerga as variáveis e as apagadas", () => {
  expect(declaradas(EXEMPLO)).toEqual(
    expect.arrayContaining(["POSTGRES_HOST", "COFRE_CHAVE"]),
  );
  expect(declaradas("# COMENTADA=1\nVALE=2")).toEqual(["VALE"]);
  expect(apagadas(SETUP)).toEqual(
    expect.arrayContaining(["ANTHROPIC_API_KEY", "COFRE_CHAVE"]),
  );
});

test("as que os testes usam ainda existem no exemplo", () => {
  expect(
    USADAS_PELOS_TESTES.filter((nome) => !declaradas(EXEMPLO).includes(nome)),
  ).toEqual([]);
});

test("toda variável do exemplo sai antes dos testes", () => {
  const fora = new Set([...apagadas(SETUP), ...USADAS_PELOS_TESTES]);

  expect(declaradas(EXEMPLO).filter((nome) => !fora.has(nome))).toEqual([]);
});
