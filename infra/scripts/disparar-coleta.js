// Dispara a coleta de editais chamando /api/v1/cron em lotes, até o endpoint
// dizer que não há próxima página. O workflow de coleta o usa no disparo à mão
// (.github/workflows/coleta.yaml).
//
// Uso: CRON_URL=https://.../api/v1/cron CRON_SECRET=... node infra/scripts/disparar-coleta.js
//
// Variáveis opcionais:
// - MODO_DA_COLETA: "completa" (padrão do servidor), "incremental",
//   "atos" (contratos e atas atualizados no PNCP), "atos-antigos" (os dos
//   órgãos do feed, uma vez), "revalidacao" (editais abertos sem conferência
//   recente, consulta direta no PNCP) ou "origem" (a fase nas plataformas de
//   origem).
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

    // 409: a incremental não tem coleta anterior de onde partir.
    erro.status = resposta.status;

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

// Páginas da origem conferidas a cada chamada ao cron (modo "origem").
const PAGINAS_DA_ORIGEM_POR_CHAMADA = 100;
const EDITAIS_POR_REVALIDACAO = 50;

// modo "revalidacao": consulta no PNCP os abertos sem conferência recente.
async function dispararRevalidacao({
  url,
  segredo,
  limiteDeChamadas,
  esperar,
  avisar,
}) {
  const total = { chamadas: 0, atualizados: 0, inalterados: 0, restantes: 1 };

  for (;;) {
    if (total.chamadas === limiteDeChamadas) {
      throw semLimiteDeChamadas(limiteDeChamadas, "A revalidação do estoque");
    }

    const lote = await chamarCronComRepeticao(
      urlDoModo(url, "revalidacao", { limite: EDITAIS_POR_REVALIDACAO }),
      segredo,
      { esperar, avisar },
    );

    total.chamadas++;
    total.atualizados += lote.atualizados ?? 0;
    total.inalterados = (total.inalterados ?? 0) + (lote.inalterados ?? 0);
    total.restantes = lote.restantes ?? 0;

    avisar(
      `Revalidação: ${lote.candidatos} candidatos, ${lote.atualizados} atualizados, ${lote.inalterados} inalterados, ${lote.erros} erros, ${lote.restantes} restantes.`,
    );

    if (lote.restantes === 0 || lote.candidatos === 0) return total;
  }
}

// modo "origem": chama o cron até não restar edital a conferir na origem
// (models/conferencia-na-origem.js). Uma chamada que não conferiu nenhum
// encerra, para não repetir para sempre.
async function dispararConferenciaNaOrigem({
  url,
  segredo,
  limiteDeChamadas,
  esperar,
  avisar,
}) {
  const total = {
    chamadas: 0,
    conferidos: 0,
    estados: {},
    motivos: {},
    adiados: 0,
  };
  const somar = (destino, origem) => {
    for (const [chave, quantos] of Object.entries(origem ?? {})) {
      destino[chave] = (destino[chave] ?? 0) + quantos;
    }
  };

  for (;;) {
    if (total.chamadas === limiteDeChamadas) {
      throw new Error(
        `A conferência na origem não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
      );
    }

    const urlDoLote = new URL(url);

    urlDoLote.searchParams.set("modo", "origem");
    urlDoLote.searchParams.set("limite", PAGINAS_DA_ORIGEM_POR_CHAMADA);

    const lote = await chamarCronComRepeticao(urlDoLote.toString(), segredo, {
      esperar,
      avisar,
    });

    total.chamadas++;
    total.conferidos += lote.conferidos;
    total.adiados += lote.adiados ?? 0;
    somar(total.estados, lote.estados);
    somar(total.motivos, lote.motivos);

    avisar(
      `Origem: ${lote.conferidos} conferidos (${JSON.stringify(lote.estados ?? {})}), não confirmados por ${JSON.stringify(lote.motivos ?? {})}, ${lote.adiados ?? 0} adiados, ${lote.restantes} restantes.`,
    );

    if (lote.restantes === 0 || lote.conferidos === 0) return total;
  }
}

// Páginas do PNCP (de 500) por chamada no modo "atos" e órgãos por chamada
// no "atos-antigos".
const PAGINAS_DE_ATOS_POR_CHAMADA = 10;
const ORGAOS_POR_CHAMADA = 20;

function urlDoModo(url, modo, parametros) {
  const urlDoLote = new URL(url);

  urlDoLote.searchParams.set("modo", modo);

  for (const [nome, valor] of Object.entries(parametros)) {
    if (valor !== null && valor !== undefined) {
      urlDoLote.searchParams.set(nome, valor);
    }
  }

  return urlDoLote.toString();
}

function semLimiteDeChamadas(limiteDeChamadas, oQue) {
  return new Error(
    `${oQue} não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
  );
}

// modo "atos": os contratos e atas atualizados no PNCP, em lotes, até o
// cron dizer que não há próxima.
async function dispararAtos({
  url,
  segredo,
  limiteDeChamadas,
  esperar,
  avisar,
}) {
  const total = { chamadas: 0, salvos: 0 };
  let coletaId = null;

  for (;;) {
    if (total.chamadas === limiteDeChamadas) {
      throw semLimiteDeChamadas(
        limiteDeChamadas,
        "A coleta de contratos e atas",
      );
    }

    const lote = await chamarCronComRepeticao(
      urlDoModo(url, "atos", {
        limiteDePaginas: PAGINAS_DE_ATOS_POR_CHAMADA,
        coletaId,
      }),
      segredo,
      { esperar, avisar },
    );

    total.chamadas++;
    total.salvos += lote.salvos;
    coletaId = lote.coleta_id;

    avisar(
      `Contratos e atas: ${lote.salvos} salvos${lote.proxima ? `, continua em ${lote.proxima.tipo}, página ${lote.proxima.pagina}` : ""}.`,
    );

    if (!lote.proxima) return total;
  }
}

// modo "atos-antigos": os contratos e atas antigos dos órgãos do feed, até
// não restar órgão. Uma chamada que não carregou nenhum encerra.
async function dispararAtosAntigos({
  url,
  segredo,
  limiteDeChamadas,
  esperar,
  avisar,
}) {
  const total = { chamadas: 0, orgaos: 0, salvos: 0, erros: 0 };

  for (;;) {
    if (total.chamadas === limiteDeChamadas) {
      throw semLimiteDeChamadas(
        limiteDeChamadas,
        "A carga de contratos e atas",
      );
    }

    const lote = await chamarCronComRepeticao(
      urlDoModo(url, "atos-antigos", { limite: ORGAOS_POR_CHAMADA }),
      segredo,
      { esperar, avisar },
    );

    total.chamadas++;
    total.orgaos += lote.orgaos;
    total.salvos += lote.salvos;
    total.erros += lote.erros;

    avisar(
      `Contratos e atas antigos: ${lote.orgaos} órgãos, ${lote.salvos} salvos, ${lote.erros} erros, ${lote.restantes} restantes.`,
    );

    if (lote.restantes === 0 || lote.orgaos === 0) return total;
  }
}

async function dispararColeta({
  url,
  segredo,
  modo,
  paginasPorChamada = 5,
  limiteDeChamadas = 1000,
  esperar = esperarDeVerdade,
  avisar = console.log,
}) {
  if (!url) throw new Error("Falta a URL do cron (CRON_URL).");
  if (!segredo) throw new Error("Falta o segredo do cron (CRON_SECRET).");

  if (modo === "atos" || modo === "atos-antigos") {
    const disparar = modo === "atos" ? dispararAtos : dispararAtosAntigos;

    return disparar({ url, segredo, limiteDeChamadas, esperar, avisar });
  }

  if (modo === "origem") {
    return dispararConferenciaNaOrigem({
      url,
      segredo,
      limiteDeChamadas,
      esperar,
      avisar,
    });
  }

  if (modo === "revalidacao") {
    return dispararRevalidacao({
      url,
      segredo,
      limiteDeChamadas,
      esperar,
      avisar,
    });
  }

  const total = {
    chamadas: 0,
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    itens: 0,
    arquivos: 0,
    erros: 0,
    ignorados: 0,
    chamadasAoPncp: 0,
    recusas429: 0,
    temposEsgotados: 0,
  };

  let paginaInicial = 1;
  let coletaId = null;
  // Na incremental, a modalidade por onde o lote seguinte continua.
  let modalidade = null;

  while (paginaInicial !== null) {
    if (total.chamadas === limiteDeChamadas) {
      throw new Error(
        `A coleta não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
      );
    }

    const urlDoLote = new URL(url);

    if (modo) urlDoLote.searchParams.set("modo", modo);
    urlDoLote.searchParams.set("limiteDePaginas", paginasPorChamada);
    urlDoLote.searchParams.set("paginaInicial", paginaInicial);
    if (coletaId) urlDoLote.searchParams.set("coletaId", coletaId);
    if (modalidade) urlDoLote.searchParams.set("modalidade", modalidade);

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
    total.ignorados += lote.ignorados ?? 0;
    total.chamadasAoPncp += lote.chamadas ?? 0;
    total.recusas429 += lote.recusas_429 ?? 0;
    total.temposEsgotados += lote.tempos_esgotados ?? 0;

    const onde = modalidade
      ? `Modalidade ${modalidade}, páginas a partir da ${paginaInicial}`
      : `Páginas a partir da ${paginaInicial}`;

    avisar(
      `${onde}: ${lote.novos} novos, ` +
        `${lote.atualizados} atualizados, ${lote.inalterados} inalterados, ` +
        `${lote.itens ?? 0} itens, ${lote.arquivos ?? 0} arquivos, ` +
        `${lote.erros} erros, ${lote.ignorados ?? 0} ignorados. ` +
        `PNCP: ${lote.chamadas ?? 0} chamadas, ${lote.recusas_429 ?? 0} recusas (429), ` +
        `${lote.tempos_esgotados ?? 0} tempos esgotados.`,
    );

    if (lote.interrompida) {
      throw new Error(
        "A coleta foi interrompida: muitas páginas seguidas com erro.",
      );
    }

    coletaId = lote.coleta_id;
    paginaInicial = lote.proxima_pagina;
    modalidade = lote.proxima_modalidade ?? null;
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
    modo: process.env.MODO_DA_COLETA || undefined,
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
