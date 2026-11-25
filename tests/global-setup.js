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

// Os testes de integração pedem as páginas e a API ao servidor. Sem ele, cada
// teste falharia sozinho com ECONNREFUSED; melhor parar antes, com uma linha.
// Quem roda só os testes de unidade (npx jest tests/unit/...) não precisa dele.
function precisaDoServidor(globalConfig) {
  const padroes = globalConfig?.testPathPatterns?.patterns ?? [];

  return (
    padroes.length === 0 || padroes.some((padrao) => !padrao.includes("unit"))
  );
}

async function exigirServidor() {
  try {
    const resposta = await fetch("http://localhost:3000/api/v1/status", {
      signal: AbortSignal.timeout(5000),
    });
    if (resposta.ok) return;
  } catch {
    // Cai na mensagem abaixo.
  }

  throw new Error(
    "Os testes de integração pedem o servidor em localhost:3000: suba o `npm run dev:teste` e rode de novo.",
  );
}

module.exports = async function globalSetup(globalConfig) {
  if (precisaDoServidor(globalConfig)) {
    await exigirServidor();
  }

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
