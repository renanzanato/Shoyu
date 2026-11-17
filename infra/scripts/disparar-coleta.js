// Dispara a coleta de editais chamando /api/v1/cron em lotes, até o endpoint
// dizer que não há próxima página. É o que o agendamento diário roda
// (.github/workflows/coleta-diaria.yaml).
//
// Uso: CRON_URL=https://.../api/v1/cron CRON_SECRET=... node infra/scripts/disparar-coleta.js
//
// Variáveis opcionais:
// - PAGINAS_POR_CHAMADA: páginas do PNCP coletadas a cada chamada (padrão 5).
// - LIMITE_DE_CHAMADAS: para depois deste tanto de chamadas (padrão 1000).

// Quantas vezes a mesma chamada é tentada antes de desistir.
const TENTATIVAS = 3;

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function chamarCron(url, segredo) {
  const resposta = await fetch(url, {
    headers: { Authorization: `Bearer ${segredo}` },
  });

  if (!resposta.ok) {
    const erro = new Error(`O cron respondeu com status ${resposta.status}.`);

    // Erro de quem chama (segredo errado, parâmetro inválido): repetir não
    // adianta.
    erro.semRepeticao = resposta.status >= 400 && resposta.status < 500;

    throw erro;
  }

  return resposta.json();
}

async function chamarCronComRepeticao(url, segredo, { esperar, avisar }) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await chamarCron(url, segredo);
    } catch (erro) {
      if (erro.semRepeticao || tentativa === TENTATIVAS) throw erro;

      avisar(`Tentativa ${tentativa} falhou (${erro.message}). Repetindo...`);
      await esperar(5000 * tentativa);
    }
  }
}

async function dispararColeta({
  url,
  segredo,
  paginasPorChamada = 5,
  limiteDeChamadas = 1000,
  esperar = esperarDeVerdade,
  avisar = console.log,
}) {
  if (!url) throw new Error("Falta a URL do cron (CRON_URL).");
  if (!segredo) throw new Error("Falta o segredo do cron (CRON_SECRET).");

  const total = {
    chamadas: 0,
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    itens: 0,
    arquivos: 0,
    erros: 0,
  };

  let paginaInicial = 1;
  let coletaId = null;

  while (paginaInicial !== null) {
    if (total.chamadas === limiteDeChamadas) {
      throw new Error(
        `A coleta não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
      );
    }

    const urlDoLote = new URL(url);

    urlDoLote.searchParams.set("limiteDePaginas", paginasPorChamada);
    urlDoLote.searchParams.set("paginaInicial", paginaInicial);
    if (coletaId) urlDoLote.searchParams.set("coletaId", coletaId);

    const lote = await chamarCronComRepeticao(urlDoLote.toString(), segredo, {
      esperar,
      avisar,
    });

    total.chamadas++;
    total.novos += lote.novos;
    total.atualizados += lote.atualizados;
    total.inalterados += lote.inalterados;
    total.itens += lote.itens ?? 0;
    total.arquivos += lote.arquivos ?? 0;
    total.erros += lote.erros;

    avisar(
      `Páginas a partir da ${paginaInicial}: ${lote.novos} novos, ` +
        `${lote.atualizados} atualizados, ${lote.inalterados} inalterados, ` +
        `${lote.itens ?? 0} itens, ${lote.arquivos ?? 0} arquivos, ` +
        `${lote.erros} erros.`,
    );

    if (lote.interrompida) {
      throw new Error(
        "A coleta foi interrompida: muitas páginas seguidas com erro.",
      );
    }

    coletaId = lote.coleta_id;
    paginaInicial = lote.proxima_pagina;
  }

  return total;
}

exports.dispararColeta = dispararColeta;

// Só roda quando o arquivo é chamado direto pelo node, não quando é importado
// pelos testes.
if (require.main === module) {
  dispararColeta({
    url: process.env.CRON_URL,
    segredo: process.env.CRON_SECRET,
    paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
    limiteDeChamadas: Number(process.env.LIMITE_DE_CHAMADAS || 1000),
  })
    .then((total) => {
      console.log("Coleta finalizada:", total);
    })
    .catch((erro) => {
      console.error(erro.message);
      process.exit(1);
    });
}
