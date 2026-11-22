const fs = require("node:fs");
const path = require("node:path");

const ARQUIVO = path.join(__dirname, ".capacidades.json");

function versaoDoPostgresNoCompose() {
  const compose = fs.readFileSync(
    path.join(__dirname, "../infra/compose.yaml"),
    "utf8",
  );
  const encontrado = compose.match(/postgres:(\d+\.\d+)/);

  return encontrado?.[1] ?? "17.6";
}

module.exports = async function globalSetup() {
  const postgresComposeVersao = versaoDoPostgresNoCompose();
  let postgresVersao = null;
  let postgresCompose = false;
  let ocr = false;

  try {
    const database = require("../infra/database.js");
    const resultado = await database.query("SHOW server_version;");
    postgresVersao = String(resultado.rows[0].server_version).split(" ")[0];
    postgresCompose = postgresVersao.startsWith(postgresComposeVersao);
  } catch {
    // Sem banco: os testes de integração falham por outro motivo.
  }

  try {
    ocr = await require("../infra/ocr.js").disponivel();
  } catch {
    ocr = false;
  }

  fs.writeFileSync(
    ARQUIVO,
    JSON.stringify({
      ocr,
      postgresCompose,
      postgresVersao,
      postgresComposeVersao,
    }),
  );
};
