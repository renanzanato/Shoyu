const fs = require("node:fs");
const path = require("node:path");
const {
  aplicarAmbienteDeTeste,
  verificarServidorDeTeste,
} = require("../infra/ambiente-de-teste.js");
const { migrarBancoDeTeste } = require("../infra/banco-de-teste.js");

const ARQUIVO = path.join(__dirname, ".capacidades.json");

function versaoDoPostgresNoCompose() {
  const compose = fs.readFileSync(
    path.join(__dirname, "../infra/compose.yaml"),
    "utf8",
  );
  const encontrado = compose.match(/postgres:(\d+\.\d+)/);

  return encontrado?.[1] ?? "17.6";
}

// Os testes de integração pedem as páginas e a API ao servidor de teste. Sem
// ele, cada teste falharia sozinho com ECONNREFUSED; melhor parar antes, com
// uma linha. Quem roda só os testes de unidade (npx jest tests/unit/...) não
// precisa dele.
function precisaDoServidor(globalConfig) {
  const padroes = globalConfig?.testPathPatterns?.patterns ?? [];

  return (
    padroes.length === 0 || padroes.some((padrao) => !padrao.includes("unit"))
  );
}

function gravarCapacidades(dados) {
  const temporario = path.join(
    __dirname,
    `.capacidades.${process.pid}.${Date.now()}.tmp`,
  );
  fs.writeFileSync(temporario, JSON.stringify(dados));
  fs.renameSync(temporario, ARQUIVO);
}

module.exports = async function globalSetup(globalConfig) {
  const ambiente = aplicarAmbienteDeTeste();

  if (precisaDoServidor(globalConfig)) {
    await verificarServidorDeTeste({
      url: ambiente.urlDeTeste,
      bancoEsperado: ambiente.bancoDeTeste,
    });
    await migrarBancoDeTeste();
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

  gravarCapacidades({
    ocr,
    postgresCompose,
    postgresVersao,
    postgresComposeVersao,
  });
};
