const { execSync } = require("node:child_process");
const database = require("../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
function rodarMigrations() {
  return execSync("npm run migrations:up:teste", {
    encoding: "utf8",
    stdio: "pipe",
  });
}

async function migrationsAplicadas() {
  const resultado = await database.query(
    "SELECT name FROM pgmigrations ORDER BY id;",
  );

  return resultado.rows.map((linha) => linha.name);
}

test("rodar as migrations duas vezes não quebra nada", async () => {
  rodarMigrations();
  const depoisDaPrimeira = await migrationsAplicadas();

  const saidaDaSegunda = rodarMigrations();
  const depoisDaSegunda = await migrationsAplicadas();

  expect(saidaDaSegunda).toContain("No migrations to run!");
  expect(depoisDaSegunda).toEqual(depoisDaPrimeira);
}, 30000);
