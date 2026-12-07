// Todo modo do cron (pages/api/v1/cron/index.js) roda sozinho: no
// agendador da coleta (infra/scripts/agendar-coletas.js) ou num workflow
// (.github/workflows/*.yaml, por MODO_DA_COLETA ou por
// `coleta-no-processo.js modo <modo>`). Um modo que ninguém chama é
// trabalho que nunca acontece, como os perfis revogados que o provedor do
// navegador recusou apagar na hora.
const fs = require("node:fs");
const path = require("node:path");

function modosDoCron() {
  const codigo = fs.readFileSync("pages/api/v1/cron/index.js", "utf8");
  const bloco = codigo.match(/^const MODOS = \{\n([\s\S]*?)\n\};$/m)[1];

  return [...bloco.matchAll(/^ {2}"?([a-z-]+)"?: \{$/gm)].map(
    ([, modo]) => modo,
  );
}

function modosAgendados() {
  const agendador = fs.readFileSync("infra/scripts/agendar-coletas.js", "utf8");
  const workflows = fs
    .readdirSync(".github/workflows")
    .filter((arquivo) => arquivo.endsWith(".yaml") || arquivo.endsWith(".yml"))
    .map((arquivo) =>
      fs.readFileSync(path.join(".github/workflows", arquivo), "utf8"),
    )
    .join("\n");

  return new Set([
    // disparar("origem") e as etapas ["atos", "Contratos e atas"].
    ...[...agendador.matchAll(/disparar\("([a-z-]+)"/g)].map(([, m]) => m),
    ...[...agendador.matchAll(/\["([a-z-]+)", "/g)].map(([, m]) => m),
    ...[...workflows.matchAll(/MODO_DA_COLETA: ([a-z-]+)$/gm)].map(
      ([, m]) => m,
    ),
    ...[...workflows.matchAll(/coleta-no-processo\.js modo ([a-z-]+)/g)].map(
      ([, m]) => m,
    ),
  ]);
}

test("a varredura enxerga os modos do cron e os agendados", () => {
  expect(modosDoCron()).toEqual(
    expect.arrayContaining(["completa", "atos-antigos", "sessao-publica"]),
  );
  expect([...modosAgendados()]).toEqual(
    expect.arrayContaining(["completa", "atos", "sessao-publica"]),
  );
});

test("todo modo do cron é chamado pelo agendador ou por um workflow", () => {
  // Falta agendar: ponha o modo nas etapas de agendar-coletas.js ou num
  // workflow com MODO_DA_COLETA.
  const agendados = modosAgendados();

  expect(modosDoCron().filter((modo) => !agendados.has(modo))).toEqual([]);
});
