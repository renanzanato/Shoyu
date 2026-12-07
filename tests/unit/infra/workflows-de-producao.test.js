const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

function texto(caminho) {
  return fs.readFileSync(caminho, "utf8");
}

test("a varredura enxerga os workflows de produção", () => {
  expect(texto(".github/workflows/migrar.yaml")).toContain("name:");
  expect(texto(".github/workflows/sessao-publica.yaml")).toContain("name:");
  expect(texto("vercel.json")).toContain("buildCommand");
});

test("a migration de produção só dispara no push da main", () => {
  const workflow = texto(".github/workflows/migrar.yaml");

  expect(workflow).not.toMatch(/pull_request/);
  expect(workflow).not.toMatch(/workflow_dispatch/);
  expect(workflow).toMatch(/branches:\s*\[main\]/);
  expect(workflow).toContain("npm run migrations:producao");
  expect(workflow).toContain("DATABASE_URL_UNPOOLED");
});

test("o build da Vercel migra antes de publicar", () => {
  expect(JSON.parse(texto("vercel.json")).buildCommand).toBe(
    "npm run migrations:producao && next build",
  );
});

test("a sessão pública roda na nuvem e não chama a máquina local", () => {
  const workflow = texto(".github/workflows/sessao-publica.yaml");

  expect(workflow).toContain("runs-on: ubuntu-latest");
  expect(workflow).not.toMatch(/self-hosted/);
  expect(workflow).not.toContain("localhost");
  expect(workflow).toContain(
    "node infra/scripts/coleta-no-processo.js modo sessao-publica",
  );
  expect(workflow).toContain('INTERCALAR_A_CADA_MINUTOS: "0"');
  expect(workflow).toContain("COFRE_CHAVE");
  expect(workflow).toContain("COMPRAS_GOV_PARTICIPACOES");
});

test("exigir-variaveis diz o nome do que falta e aceita o que está preenchido", () => {
  const rodar = (env) =>
    execFileSync(process.execPath, ["infra/scripts/exigir-variaveis.js"], {
      env: { ...process.env, ...env },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

  expect(() => rodar({ EXIGIR: "COFRE_CHAVE", COFRE_CHAVE: "" })).toThrow(
    /COFRE_CHAVE/,
  );

  expect(rodar({ EXIGIR: "COFRE_CHAVE", COFRE_CHAVE: "valor" })).toBe("");
});
