// Mantém a coleta rodando sozinha: uma incremental já ao começar e depois a
// cada hora cheia; aos domingos às 06:00 (Brasília), a completa. Depois de
// cada coleta, confere a fase nas plataformas de origem. A busca só
// mostra o que foi conferido no PNCP nas últimas horas (models/filtro.js),
// então sem este agendador rodando a busca esvazia.
//
// Uso: npm run coleta:agendar
// (lê o CRON_SECRET do .env.development e chama o servidor local)
//
// Com --uma-vez, roda só a rodada desta hora e sai: é o que o workflow do
// GitHub chama a cada hora (.github/workflows/coleta.yaml). Use um ou outro,
// não os dois: senão a mesma coleta roda duas vezes.
//
// Variáveis opcionais:
// - CRON_URL: o endpoint do cron (padrão http://localhost:3000/api/v1/cron).
// - PAGINAS_POR_CHAMADA: páginas do PNCP por chamada ao cron (padrão 5).

const { dispararColeta } = require("./disparar-coleta.js");

const UMA_HORA_MS = 60 * 60 * 1000;
const DOMINGO = 0;
const HORA_DA_COMPLETA = 6;

const DIA_E_HORA_EM_BRASILIA = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Sao_Paulo",
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
});
const DIAS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// A próxima hora cheia depois de `agora` (o fuso de Brasília não tem meia
// hora: a hora cheia é a mesma em UTC).
function proximaRodada(agora) {
  return new Date(
    (Math.floor(agora.getTime() / UMA_HORA_MS) + 1) * UMA_HORA_MS,
  );
}

// "completa" no domingo às 06:00 de Brasília; "incremental" no resto.
function modoDaRodada(momento) {
  const partes = Object.fromEntries(
    DIA_E_HORA_EM_BRASILIA.formatToParts(momento).map(({ type, value }) => [
      type,
      value,
    ]),
  );

  const domingo = DIAS.indexOf(partes.weekday) === DOMINGO;

  return domingo && Number(partes.hour) === HORA_DA_COMPLETA
    ? "completa"
    : "incremental";
}

// Uma coleta. A incremental sem coleta anterior de onde partir (409) vira a
// completa. Depois, com a coleta certa ou não, os contratos e atas das
// compras (models/atos-da-compra.js), a revalidação do estoque e a conferência
// da fase nas plataformas de origem (models/conferencia-na-origem.js). Erro não
// derruba o agendador: avisa e a próxima hora tenta de novo. Devolve se todas
// as etapas deram certo.
async function rodar(modo, { disparar, avisar }) {
  let ok = true;

  try {
    try {
      avisar(`Coleta ${modo} começou.`);
      avisar(
        `Coleta ${modo} terminou: ${JSON.stringify(await disparar(modo))}`,
      );
    } catch (erro) {
      if (modo !== "incremental" || erro.status !== 409) throw erro;

      avisar("Sem coleta anterior para a incremental: fazendo a completa.");
      avisar(
        `Coleta completa terminou: ${JSON.stringify(await disparar("completa"))}`,
      );
    }
  } catch (erro) {
    avisar(`A coleta ${modo} falhou: ${erro.message}`);
    ok = false;
  }

  // Depois da coleta: os contratos e atas das compras (o que o PNCP
  // atualizou e, uma vez por órgão, os antigos) e a fase na origem.
  const etapas = [
    ["atos", "Contratos e atas"],
    ["atos-antigos", "Contratos e atas antigos"],
    ["revalidacao", "Revalidação do estoque"],
  ];

  for (const [etapa, nome] of etapas) {
    try {
      avisar(`${nome} começaram.`);
      avisar(`${nome} terminaram: ${JSON.stringify(await disparar(etapa))}`);
    } catch (erro) {
      avisar(`${nome} falharam: ${erro.message}`);
      ok = false;
    }
  }

  try {
    avisar("Conferência na origem começou.");
    avisar(
      `Conferência na origem terminou: ${JSON.stringify(await disparar("origem"))}`,
    );
  } catch (erro) {
    avisar(`A conferência na origem falhou: ${erro.message}`);
    ok = false;
  }

  return ok;
}

// A rodada de agora, no modo desta hora: o que o workflow do GitHub roda a
// cada hora (.github/workflows/coleta.yaml). Devolve se deu certo.
function rodadaDaHora({ agora = () => new Date(), disparar, avisar }) {
  return rodar(modoDaRodada(agora()), { disparar, avisar });
}

// Roda já e depois a cada hora cheia. A rodada que passou enquanto a coleta
// anterior ainda rodava não acumula: segue para a próxima hora cheia.
async function agendar({
  agora = () => new Date(),
  esperar = esperarDeVerdade,
  disparar,
  avisar = console.log,
  limiteDeRodadas = Infinity,
}) {
  let momento = agora();

  for (let rodada = 1; ; rodada++) {
    await rodar(modoDaRodada(momento), { disparar, avisar });

    if (rodada >= limiteDeRodadas) return;

    const proxima = proximaRodada(agora());

    await esperar(proxima.getTime() - agora().getTime());
    momento = proxima;
  }
}

exports.proximaRodada = proximaRodada;
exports.modoDaRodada = modoDaRodada;
exports.rodar = rodar;
exports.rodadaDaHora = rodadaDaHora;
exports.agendar = agendar;

// Só roda quando o arquivo é chamado direto pelo node, não quando é importado
// pelos testes.
// Com --uma-vez, roda só a rodada desta hora e sai (o workflow do GitHub);
// sem, fica rodando de hora em hora.
if (require.main === module) {
  const url = process.env.CRON_URL || "http://localhost:3000/api/v1/cron";
  const avisar = (texto) =>
    console.log(`[${new Date().toISOString()}] ${texto}`);
  const disparar = (modo) =>
    dispararColeta({
      url,
      segredo: process.env.CRON_SECRET,
      modo,
      paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
      avisar,
    });

  if (process.argv.includes("--uma-vez")) {
    rodadaDaHora({ disparar, avisar }).then((ok) => {
      process.exit(ok ? 0 : 1);
    });
  } else {
    agendar({ disparar, avisar });
  }
}
