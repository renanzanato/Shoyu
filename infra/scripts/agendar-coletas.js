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

function lerRelogioMs(agora) {
  const valor = agora();

  return valor instanceof Date ? valor.getTime() : Number(valor);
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
// completa. Depois, com a coleta certa ou não: contratos e atas das compras
// (models/atos-da-compra.js), revalidação do estoque, Onda 2 de hidratação de
// detalhes (filtrando editais já excluídos pelo cabeçalho ou ato), conferência
// da fase nas plataformas de origem e, no encerramento explícito da rodada, o
// registro dos indicadores de qualidade na coleta daquela execução. Em rodadas
// longas, intercala uma incremental sempre que o intervalo desde a última
// presença atingir `intercalarCadaMs`, sem deixar o catálogo perder a Garantia
// de 3 horas. Erro não derruba o agendador: avisa e a próxima hora tenta de
// novo. Devolve se todas as etapas deram certo.
async function rodar(
  modo,
  {
    disparar,
    avisar,
    agora = () => new Date(),
    intercalarCadaMs = UMA_HORA_MS,
  },
) {
  let ok = true;
  let presencaOk = false;
  let coletaId = null;

  try {
    try {
      avisar(`Coleta ${modo} começou.`);
      const resultado = await disparar(modo);
      coletaId = resultado?.coleta_id ?? null;
      avisar(`Coleta ${modo} terminou: ${JSON.stringify(resultado)}`);
      presencaOk = true;
    } catch (erro) {
      if (modo !== "incremental" || erro.status !== 409) throw erro;

      avisar(
        "Sem coleta recente de onde a incremental partir: fazendo a completa.",
      );
      const resultado = await disparar("completa");
      coletaId = resultado?.coleta_id ?? null;
      avisar(`Coleta completa terminou: ${JSON.stringify(resultado)}`);
      presencaOk = true;
    }
  } catch (erro) {
    if (erro?.coletaId) coletaId = erro.coletaId;
    avisar(`A coleta ${modo} falhou: ${erro.message}`);
    ok = false;
  }

  let ultimaPresencaMs = lerRelogioMs(agora);

  async function intercalarSeNecessario() {
    if (
      !presencaOk ||
      typeof intercalarCadaMs !== "number" ||
      intercalarCadaMs <= 0 ||
      lerRelogioMs(agora) - ultimaPresencaMs < intercalarCadaMs
    ) {
      return;
    }

    try {
      avisar(
        "Intercalação incremental começou para manter a Garantia de 3 horas.",
      );
      avisar(
        `Intercalação incremental terminou: ${JSON.stringify(await disparar("incremental"))}`,
      );
    } catch (erro) {
      if (erro.status === 409) {
        avisar("Sem coleta recente para intercalar incremental; seguindo.");
      } else {
        avisar(`Intercalação incremental falhou: ${erro.message}`);
        ok = false;
      }
    }

    ultimaPresencaMs = lerRelogioMs(agora);
  }

  // Depois da coleta de presença: contratos e atas, revalidação, Onda 2 de
  // hidratação de detalhes, o resultado dos editais do Funil no PNCP (depois
  // dos contratos, que também dizem quem ganhou), o e-mail dos avisos, os
  // perfis do navegador que o provedor não apagou na hora (models/
  // perfis-do-navegador.js) e a conferência na origem.
  const etapas = [
    ["atos", "Contratos e atas"],
    ["atos-antigos", "Contratos e atas antigos"],
    ["revalidacao", "Revalidação do estoque"],
    ["detalhes", "Hidratação de detalhes"],
    ["resultados", "Resultados dos editais do Funil"],
    ["avisos", "E-mails dos avisos"],
    ["perfis", "Perfis revogados no navegador"],
  ];

  for (const [etapa, nome] of etapas) {
    await intercalarSeNecessario();

    try {
      const singular = etapa === "detalhes" || etapa === "revalidacao";
      avisar(`${nome} ${singular ? "começou" : "começaram"}.`);
      const resultado = await disparar(etapa);
      avisar(
        `${nome} ${singular ? "terminou" : "terminaram"}: ${JSON.stringify(resultado)}`,
      );

      if (resultado?.intercalacoes > 0) {
        ultimaPresencaMs = lerRelogioMs(agora);
      }
    } catch (erro) {
      const singular = etapa === "detalhes" || etapa === "revalidacao";
      avisar(`${nome} ${singular ? "falhou" : "falharam"}: ${erro.message}`);
      ok = false;
    }
  }

  await intercalarSeNecessario();

  try {
    avisar("Conferência na origem começou.");
    avisar(
      `Conferência na origem terminou: ${JSON.stringify(await disparar("origem"))}`,
    );
  } catch (erro) {
    avisar(`A conferência na origem falhou: ${erro.message}`);
    ok = false;
  }

  // Encerramento explícito da rodada horária (issue #39): grava o retrato de
  // qualidade na coleta desta execução somente após a Confirmação na origem.
  if (presencaOk || coletaId) {
    try {
      avisar("Registro de qualidade da rodada começou.");
      const resultado = coletaId
        ? await disparar("qualidade", { coletaId })
        : await disparar("qualidade");
      avisar(
        `Registro de qualidade da rodada terminou: ${JSON.stringify(resultado)}`,
      );
    } catch (erro) {
      avisar(`O registro de qualidade da rodada falhou: ${erro.message}`);
      ok = false;
    }
  } else {
    avisar(
      "Registro de qualidade da rodada ignorado: nenhuma coleta iniciada nesta rodada.",
    );
  }

  return ok;
}

// A rodada de agora, no modo desta hora: o que o workflow do GitHub roda a
// cada hora (.github/workflows/coleta.yaml). Devolve se deu certo.
function rodadaDaHora({
  agora = () => new Date(),
  disparar,
  avisar,
  intercalarCadaMs,
}) {
  return rodar(modoDaRodada(agora()), {
    disparar,
    avisar,
    agora,
    intercalarCadaMs,
  });
}

// Roda já e depois a cada hora cheia. A rodada que passou enquanto a coleta
// anterior ainda rodava não acumula: segue para a próxima hora cheia.
async function agendar({
  agora = () => new Date(),
  esperar = esperarDeVerdade,
  disparar,
  avisar = console.log,
  limiteDeRodadas = Infinity,
  intercalarCadaMs,
}) {
  let momento = agora();

  for (let rodada = 1; ; rodada++) {
    await rodar(modoDaRodada(momento), {
      disparar,
      avisar,
      agora,
      intercalarCadaMs,
    });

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
  const disparar = (modo, opcoes = {}) =>
    dispararColeta({
      url,
      segredo: process.env.CRON_SECRET,
      modo,
      paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
      avisar,
      ...opcoes,
    });

  if (process.argv.includes("--uma-vez")) {
    rodadaDaHora({ disparar, avisar }).then((ok) => {
      process.exit(ok ? 0 : 1);
    });
  } else {
    agendar({ disparar, avisar });
  }
}
