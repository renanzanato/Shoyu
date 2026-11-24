// Confere os alertas de qualidade do feed (issue #6) depois da coleta: lê
// GET /api/v1/status, imprime cada alerta e sai com 1 se houver algum
// crítico. É o passo "Qualidade do feed" do workflow da coleta
// (.github/workflows/coleta.yaml): o workflow falha e o GitHub avisa por
// e-mail. O que fazer em cada alerta: docs/monitoramento.md.
//
// Uso: node infra/scripts/conferir-qualidade.js
//
// Variáveis opcionais:
// - STATUS_URL: o endpoint do status. Sem ela, sai do CRON_URL
//   (…/api/v1/cron → …/api/v1/status) ou do servidor local.

function urlDoStatus(env = process.env) {
  if (env.STATUS_URL) return env.STATUS_URL;

  if (env.CRON_URL)
    return new URL(
      "status",
      `${env.CRON_URL.replace(/\/cron\/?$/, "")}/`,
    ).toString();

  return "http://localhost:3000/api/v1/status";
}

async function buscarStatusDe(url, buscar = fetch) {
  const resposta = await buscar(url);

  if (!resposta.ok) {
    throw new Error(`O status respondeu com ${resposta.status}.`);
  }

  return resposta.json();
}

// Devolve true quando não há alerta crítico. Status fora do ar conta como
// crítico: sem ele, ninguém sabe se o feed está bom.
async function conferirAlertas({ buscarStatus, avisar = console.log }) {
  let status;

  try {
    status = await buscarStatus();
  } catch (erro) {
    avisar(`[critico] Não deu para ler o status: ${erro.message}`);

    return false;
  }

  const alertas = status.qualidade?.alertas ?? [];

  if (alertas.length === 0) {
    avisar("Qualidade do feed: nenhum alerta.");

    return true;
  }

  for (const { nivel, codigo, mensagem, procedimento } of alertas) {
    avisar(`[${nivel}] ${codigo}: ${mensagem} (ver ${procedimento})`);
  }

  return !alertas.some(({ nivel }) => nivel === "critico");
}

exports.urlDoStatus = urlDoStatus;
exports.buscarStatusDe = buscarStatusDe;
exports.conferirAlertas = conferirAlertas;

if (require.main === module) {
  const url = urlDoStatus();

  conferirAlertas({
    buscarStatus: () => buscarStatusDe(url),
    avisar: (texto) => console.log(`[${new Date().toISOString()}] ${texto}`),
  }).then((ok) => process.exit(ok ? 0 : 1));
}
