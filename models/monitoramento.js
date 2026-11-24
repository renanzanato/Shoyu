const database = require("../infra/database.js");
const edital = require("./edital.js");
const filtro = require("./filtro.js");
const faseNaOrigem = require("./fase-na-origem.js");

// A plataforma de origem pelo domínio do link_sistema_origem. Os ids das
// plataformas que o Shoyu lê são os de models/fase-na-origem.js.
const PLATAFORMA_DO_LINK = `
  CASE
    WHEN link_sistema_origem IS NULL OR trim(link_sistema_origem) = ''
      THEN 'sem_link'
    WHEN link_sistema_origem ~* 'estaleiro\\.serpro|compras\\.gov|comprasnet'
      THEN 'compras_gov'
    WHEN link_sistema_origem ~* 'portaldecompraspublicas'
      THEN 'portal_de_compras_publicas'
    WHEN link_sistema_origem ~* 'bllcompras|bll\\.org'
      THEN 'bll'
    WHEN link_sistema_origem ~* 'bnccompras|bnc\\.org'
      THEN 'bnc'
    WHEN link_sistema_origem ~* 'licitardigital'
      THEN 'licitar_digital'
    WHEN link_sistema_origem ~* 'licitacoes-e2\\.bb'
      THEN 'bb_licitacoes'
    WHEN link_sistema_origem ~* 'pregaobanrisul'
      THEN 'banrisul'
    ELSE 'outros'
  END
`;

// Indicadores da qualidade do pipeline (issue #6). Tudo vem do banco; não
// chama o PNCP.
async function indicadoresDoFeed() {
  const horas = filtro.HORAS_DE_GARANTIA;

  const [abertos, comGarantia, semGarantia, semDetalhes, plataformas, origem] =
    await Promise.all([
      edital.contarAbertos(),
      edital.contarComGarantia(horas),
      edital.contarAbertosSemGarantia(horas),
      edital.contarSemDetalhesColetados(),
      origensNoFeed(),
      confirmacoesNaOrigem(),
    ]);

  return {
    horasDeGarantia: horas,
    abertos,
    comGarantia,
    semGarantia,
    semDetalhes,
    plataformas,
    origem,
  };
}

// A confirmação nas plataformas de origem que o Shoyu lê (issue #5), por
// plataforma:
// - aceitando e naoAceitando: confirmações que ainda valem
//   (models/confirmacao-na-origem.js; o mesmo critério de models/filtro.js);
// - naoConfirmado: conferências sem confirmação que valha;
// - divergencias: "não aceitando" na origem com o PNCP dizendo que ainda
//   recebe propostas (prazo no futuro, situação divulgada). É a frequência
//   de divergências a acompanhar;
// - motivos24h: por que as tentativas das últimas 24 h não confirmaram.
async function confirmacoesNaOrigem() {
  const resultado = await database.query(`
    WITH conferencias AS (
      SELECT
        conferencias_na_origem.*,
        editais.data_encerramento_proposta,
        editais.situacao_compra_id,
        (
          conferencias_na_origem.estado IN ('aceitando', 'nao_aceitando')
          AND conferencias_na_origem.confirmado_em IS NOT NULL
          AND conferencias_na_origem.valido_ate >= now()
          AND (
            editais.data_atualizacao_global IS NULL
            OR editais.data_atualizacao_global <= conferencias_na_origem.confirmado_em
          )
        ) AS valida
      FROM conferencias_na_origem
      JOIN editais ON editais.id = conferencias_na_origem.edital_id
    ),
    motivos AS (
      SELECT plataforma, jsonb_object_agg(tentativa_resultado, total) AS motivos
      FROM (
        SELECT plataforma, tentativa_resultado, count(*)::int AS total
        FROM conferencias
        WHERE conferido_em >= now() - interval '24 hours'
          AND tentativa_resultado IS NOT NULL
          AND tentativa_resultado <> 'confirmado'
        GROUP BY 1, 2
      ) contagem
      GROUP BY 1
    )
    SELECT
      conferencias.plataforma,
      count(*) FILTER (WHERE valida AND estado = 'aceitando')::int AS aceitando,
      count(*) FILTER (WHERE valida AND estado = 'nao_aceitando')::int AS nao_aceitando,
      count(*) FILTER (WHERE NOT valida)::int AS nao_confirmado,
      count(*) FILTER (
        WHERE valida AND estado = 'nao_aceitando'
          AND data_encerramento_proposta >= now()
          AND coalesce(situacao_compra_id, 1) NOT IN (2, 3, 4)
      )::int AS divergencias,
      coalesce(motivos.motivos, '{}'::jsonb) AS motivos_24h
    FROM conferencias
    LEFT JOIN motivos ON motivos.plataforma = conferencias.plataforma
    GROUP BY conferencias.plataforma, motivos.motivos
    ORDER BY conferencias.plataforma;
  `);

  return resultado.rows.map((linha) => ({
    plataforma: linha.plataforma,
    aceitando: linha.aceitando,
    naoAceitando: linha.nao_aceitando,
    naoConfirmado: linha.nao_confirmado,
    divergencias: linha.divergencias,
    motivos24h: linha.motivos_24h,
  }));
}

// Quantos editais abertos por domínio do link_sistema_origem (amostra issue
// #5).
async function origensNoFeed() {
  const resultado = await database.query(`
    SELECT
      ${PLATAFORMA_DO_LINK} AS plataforma,
      count(*)::int AS total
    FROM editais
    WHERE data_encerramento_proposta IS NULL
       OR data_encerramento_proposta >= now()
    GROUP BY 1
    ORDER BY total DESC;
  `);

  return resultado.rows;
}

// ---------------------------------------------------------------------
// Qualidade por execução da coleta (issue #6): o fornecedor ainda consegue
// mandar proposta para o que o Shoyu recomenda? Os indicadores são medidos
// ao fim de cada coleta (registrarNaColeta, chamado por models/coleta.js)
// e na hora em GET /api/v1/status (qualidade). Os limiares e o que fazer em
// cada alerta estão em docs/monitoramento.md.

const UMA_HORA_S = 60 * 60;

// Revisáveis: ver docs/monitoramento.md.
const LIMIARES = {
  // Atraso da última coleta íntegra. Passou das horas de garantia, a busca
  // começa a esvaziar (models/filtro.js, CONDICAO_DE_ABERTO).
  atrasoAvisoS: 2 * UMA_HORA_S,
  atrasoCriticoS: filtro.HORAS_DE_GARANTIA * UMA_HORA_S,
  // Coleta sem finalizada_em há mais que isso: foi cortada.
  cortadaS: UMA_HORA_S,
  // Execuções terminadas seguidas sem nenhuma íntegra.
  seguidasSemIntegraCritico: 3,
  // Parte dos editais com prazo aberto fora do feed por falta de conferência
  // recente no PNCP.
  semConferenciaAviso: 0.2,
  semConferenciaCritico: 0.5,
  // Divergências PNCP × origem: aviso quando a taxa passa do dobro da
  // mediana das execuções anteriores; crítico acima da taxa fixa. Os dois
  // só com um mínimo de divergências, para poucos confirmados não
  // dispararem. Linha de base: 5 de 70 (7%) na BLL/BNC em 22/11/2026.
  divergenciaMultiplo: 2,
  divergenciaMinima: 3,
  divergenciaCritica: 0.15,
  execucoesDeReferencia: 24,
  // Cobertura da verificação na origem, só nas plataformas que o Shoyu lê,
  // e só com abertos suficientes para a proporção dizer algo.
  coberturaAviso: 0.5,
  coberturaCritica: 0.2,
  coberturaMinimoDeAbertos: 5,
};

const PROCEDIMENTOS = "docs/monitoramento.md";

const PLATAFORMAS_INTEGRADAS = new Set(
  faseNaOrigem.PLATAFORMAS.map(({ id }) => id),
);

// Por que a plataforma não é verificada na origem: a lacuna de cobertura
// fica explícita (docs/fase-na-origem.md).
const LACUNAS = {
  compras_gov:
    "Compras.gov.br: sem fonte oficial com a fase da sessão e página com hCaptcha",
  licitar_digital: "Licitar Digital: página atrás do desafio do Cloudflare",
  bb_licitacoes: "Licitações-e (BB): sem integração",
  banrisul: "Pregão Banrisul: sem integração",
  sem_link: "O PNCP não informa o link da plataforma de origem",
  outros: "Portais diversos sem integração",
};

// Uma execução da coleta é íntegra quando terminou, sem interrupção e sem
// nenhuma página ou edital com erro. É a que garante o feed.
const INTEGRA = "finalizada_em IS NOT NULL AND NOT interrompida AND erros = 0";

function segundos(valor) {
  return valor === null || valor === undefined
    ? null
    : Math.round(Number(valor));
}

// A última coleta íntegra, a última execução e quantas terminaram seguidas
// sem ser íntegras.
async function indicadoresDaColeta() {
  const resultado = await database.query(`
    WITH ultima_integra AS (
      SELECT id, modo, iniciada_em, finalizada_em,
        extract(epoch FROM now() - finalizada_em) AS atraso_s
      FROM coletas
      WHERE ${INTEGRA}
      ORDER BY finalizada_em DESC
      LIMIT 1
    ),
    ultima AS (
      SELECT *,
        extract(epoch FROM now() - iniciada_em) AS desde_o_inicio_s,
        (
          SELECT count(*)::int
          FROM jsonb_array_elements(detalhes_dos_erros) AS erro
          WHERE NOT (erro ? 'numeroControlePNCP')
        ) AS paginas_com_erro
      FROM coletas
      ORDER BY iniciada_em DESC
      LIMIT 1
    )
    SELECT
      (SELECT to_jsonb(ultima_integra) FROM ultima_integra) AS ultima_integra,
      (SELECT to_jsonb(ultima) - 'detalhes_dos_erros' - 'plano' - 'qualidade' FROM ultima) AS ultima,
      (
        SELECT count(*)::int FROM coletas
        WHERE finalizada_em IS NOT NULL
          AND NOT (${INTEGRA})
          AND iniciada_em > coalesce(
            (SELECT iniciada_em FROM ultima_integra), '-infinity'
          )
      ) AS seguidas_sem_integra;
  `);

  const {
    ultima_integra: integra,
    ultima,
    seguidas_sem_integra,
  } = resultado.rows[0];

  let ultimaExecucao = null;

  if (ultima) {
    const terminou = ultima.finalizada_em !== null;
    const paginasComErro = ultima.paginas_com_erro;

    ultimaExecucao = {
      id: ultima.id,
      modo: ultima.modo,
      iniciadaEm: ultima.iniciada_em,
      finalizadaEm: ultima.finalizada_em,
      situacao: terminou
        ? ultima.interrompida
          ? "interrompida"
          : "finalizada"
        : "em_andamento",
      integra: terminou && !ultima.interrompida && ultima.erros === 0,
      erros: ultima.erros,
      paginasComErro,
      editaisComErro: ultima.erros - paginasComErro,
      // Páginas que ainda faltam: as que não vieram na execução que não
      // terminou, mais as que deram erro.
      paginasPendentes:
        (terminou || ultima.total_paginas === null
          ? 0
          : Math.max(ultima.total_paginas - ultima.paginas_coletadas, 0)) +
        paginasComErro,
      interrompida: ultima.interrompida,
      emAndamentoHaS: terminou ? null : segundos(ultima.desde_o_inicio_s),
    };
  }

  return {
    ultimaIntegra: integra
      ? {
          id: integra.id,
          modo: integra.modo,
          finalizadaEm: integra.finalizada_em,
          atrasoS: segundos(integra.atraso_s),
        }
      : null,
    ultima: ultimaExecucao,
    seguidasSemIntegra: seguidas_sem_integra,
  };
}

// Cada edital que ainda aceitaria proposta pelo prazo (do PNCP ou da
// origem), com o primeiro motivo que o tira do feed (null se está no feed),
// a plataforma e se a fase foi confirmada na origem.
function consultaDosAbertosPeloPrazo() {
  const motivo = `CASE
    ${filtro.MOTIVOS_DE_EXCLUSAO.map(
      ([nome, condicao]) => `WHEN ${condicao} THEN '${nome}'`,
    ).join("\n    ")}
  END`;

  return `
    SELECT
      numero_controle_pncp,
      ${motivo} AS motivo,
      ${PLATAFORMA_DO_LINK} AS plataforma,
      EXISTS (
        SELECT 1 FROM conferencias_na_origem
        WHERE ${filtro.VALIDA_NA_ORIGEM}
      ) AS verificado_na_origem
    FROM editais
    WHERE ${filtro.PRAZO_ABERTO_EM_ALGUMA_FONTE}
  `;
}

// O motivo que tira cada edital do feed (null quando ele está no feed), dos
// informados que ainda aceitariam proposta pelo prazo. Para conferir casos
// (testes e a amostra em docs/qualidade-do-feed/).
async function motivosDeExclusao(numerosDeControle) {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, motivo, plataforma, verificado_na_origem
      FROM (${consultaDosAbertosPeloPrazo()}) AS abertos
      WHERE numero_controle_pncp = ANY($1);
    `,
    values: [numerosDeControle],
  });

  return Object.fromEntries(
    resultado.rows.map((linha) => [
      linha.numero_controle_pncp,
      {
        motivo: linha.motivo,
        plataforma: linha.plataforma,
        verificadoNaOrigem: linha.verificado_na_origem,
      },
    ]),
  );
}

// Editais fora do feed por motivo e a cobertura da verificação na origem
// por plataforma, numa consulta só.
async function exclusoesECobertura() {
  const resultado = await database.query(`
    WITH abertos AS (${consultaDosAbertosPeloPrazo()})
    SELECT
      plataforma,
      coalesce(motivo, 'no_feed') AS motivo,
      count(*)::int AS total,
      count(*) FILTER (WHERE verificado_na_origem)::int AS verificados
    FROM abertos
    GROUP BY 1, 2;
  `);

  const porMotivo = Object.fromEntries(
    [...filtro.MOTIVOS_DE_EXCLUSAO.map(([nome]) => nome), "no_feed"].map(
      (nome) => [nome, 0],
    ),
  );
  const porPlataforma = new Map();
  let abertosPeloPrazo = 0;

  for (const linha of resultado.rows) {
    porMotivo[linha.motivo] += linha.total;
    abertosPeloPrazo += linha.total;

    const plataforma = porPlataforma.get(linha.plataforma) ?? {
      plataforma: linha.plataforma,
      abertos: 0,
      noFeed: 0,
      verificadosNaOrigem: 0,
      noFeedVerificadosNaOrigem: 0,
    };

    plataforma.abertos += linha.total;
    plataforma.verificadosNaOrigem += linha.verificados;

    if (linha.motivo === "no_feed") {
      plataforma.noFeed += linha.total;
      plataforma.noFeedVerificadosNaOrigem += linha.verificados;
    }

    porPlataforma.set(linha.plataforma, plataforma);
  }

  const cobertura = [...porPlataforma.values()]
    .map((plataforma) => {
      const integrada = PLATAFORMAS_INTEGRADAS.has(plataforma.plataforma);

      return {
        ...plataforma,
        integrada,
        cobertura:
          plataforma.abertos > 0
            ? plataforma.verificadosNaOrigem / plataforma.abertos
            : null,
        lacuna: integrada
          ? null
          : (LACUNAS[plataforma.plataforma] ?? LACUNAS.outros),
      };
    })
    .sort((a, b) => b.abertos - a.abertos);

  return {
    exclusoes: {
      abertosPeloPrazo,
      noFeed: porMotivo.no_feed,
      porMotivo,
    },
    cobertura,
  };
}

// Os indicadores de qualidade agora, do banco (não chama o PNCP nem a
// origem). É o que fica gravado em coletas.qualidade.
async function indicadoresDeQualidade() {
  const [coleta, { exclusoes, cobertura }, origem] = await Promise.all([
    indicadoresDaColeta(),
    exclusoesECobertura(),
    confirmacoesNaOrigem(),
  ]);

  const confirmados = origem.reduce(
    (soma, linha) => soma + linha.aceitando + linha.naoAceitando,
    0,
  );
  const divergencias = origem.reduce(
    (soma, linha) => soma + linha.divergencias,
    0,
  );

  return {
    medidoEm: new Date().toISOString(),
    coleta,
    exclusoes,
    origem: {
      confirmados,
      divergencias,
      taxaDeDivergencia: confirmados > 0 ? divergencias / confirmados : null,
      porPlataforma: origem,
    },
    cobertura,
  };
}

// Os indicadores gravados nas últimas execuções, da mais nova para a mais
// velha.
async function historico({ limite = LIMIARES.execucoesDeReferencia } = {}) {
  const resultado = await database.query({
    text: `
      SELECT qualidade FROM coletas
      WHERE qualidade IS NOT NULL
      ORDER BY iniciada_em DESC
      LIMIT $1;
    `,
    values: [limite],
  });

  return resultado.rows.map((linha) => linha.qualidade);
}

// Mede e grava na linha da coleta. Não lança: a coleta já terminou, e uma
// medição que falha não pode desfazê-la (qualidade fica null).
async function registrarNaColeta(coletaId) {
  try {
    const indicadores = await indicadoresDeQualidade();

    await database.query({
      text: "UPDATE coletas SET qualidade = $2 WHERE id = $1;",
      values: [coletaId, JSON.stringify(indicadores)],
    });

    return indicadores;
  } catch (erro) {
    console.error(`Qualidade da coleta ${coletaId}: ${erro.message}`);

    return null;
  }
}

function mediana(valores) {
  if (valores.length === 0) return null;

  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);

  return ordenados.length % 2
    ? ordenados[meio]
    : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

function horas(segundosTotais) {
  return `${(segundosTotais / UMA_HORA_S).toFixed(1).replace(".", ",")} h`;
}

function porcentagem(fracao) {
  return `${(fracao * 100).toFixed(1).replace(".", ",")}%`;
}

function alerta(codigo, nivel, mensagem, { valor, limiar }) {
  return {
    codigo,
    nivel,
    mensagem,
    valor,
    limiar,
    procedimento: `${PROCEDIMENTOS}#${codigo.replaceAll("_", "-")}`,
  };
}

// Os alertas dos indicadores, contra os limiares. `anteriores` são os
// indicadores das execuções anteriores (historico), para a tendência.
// Função pura.
function avaliarAlertas(indicadores, anteriores = [], limiares = LIMIARES) {
  const alertas = [];
  const { coleta, exclusoes, origem, cobertura } = indicadores;

  // Coleta atrasada.
  if (!coleta.ultimaIntegra) {
    alertas.push(
      alerta(
        "coleta_atrasada",
        "critico",
        "Nenhuma coleta íntegra registrada.",
        {
          valor: null,
          limiar: limiares.atrasoCriticoS,
        },
      ),
    );
  } else {
    const { atrasoS } = coleta.ultimaIntegra;
    const nivel =
      atrasoS > limiares.atrasoCriticoS
        ? "critico"
        : atrasoS > limiares.atrasoAvisoS
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "coleta_atrasada",
          nivel,
          `A última coleta íntegra terminou há ${horas(atrasoS)}.`,
          {
            valor: atrasoS,
            limiar:
              nivel === "critico"
                ? limiares.atrasoCriticoS
                : limiares.atrasoAvisoS,
          },
        ),
      );
    }
  }

  // Coleta cortada no meio.
  const ultima = coleta.ultima;

  if (ultima?.emAndamentoHaS > limiares.cortadaS) {
    alertas.push(
      alerta(
        "coleta_cortada",
        "aviso",
        `A coleta ${ultima.modo} começou há ${horas(ultima.emAndamentoHaS)} e não terminou (${ultima.paginasPendentes} páginas pendentes).`,
        { valor: ultima.emAndamentoHaS, limiar: limiares.cortadaS },
      ),
    );
  }

  // Falha parcial.
  if (coleta.seguidasSemIntegra >= limiares.seguidasSemIntegraCritico) {
    alertas.push(
      alerta(
        "falha_parcial",
        "critico",
        `${coleta.seguidasSemIntegra} coletas seguidas terminaram com erro ou interrompidas.`,
        {
          valor: coleta.seguidasSemIntegra,
          limiar: limiares.seguidasSemIntegraCritico,
        },
      ),
    );
  } else if (ultima && ultima.situacao !== "em_andamento" && !ultima.integra) {
    alertas.push(
      alerta(
        "falha_parcial",
        "aviso",
        `A última coleta ${ultima.modo} ${ultima.interrompida ? "foi interrompida" : "terminou com erro"}: ${ultima.paginasComErro} páginas e ${ultima.editaisComErro} editais com erro.`,
        { valor: ultima.erros, limiar: 0 },
      ),
    );
  }

  // Feed sem garantia: editais com prazo aberto sem conferência recente.
  if (exclusoes.abertosPeloPrazo > 0) {
    const fracao =
      exclusoes.porMotivo.sem_conferencia_recente / exclusoes.abertosPeloPrazo;
    const nivel =
      fracao > limiares.semConferenciaCritico
        ? "critico"
        : fracao > limiares.semConferenciaAviso
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "feed_sem_garantia",
          nivel,
          `${porcentagem(fracao)} dos editais com prazo aberto estão fora do feed por falta de conferência recente no PNCP.`,
          {
            valor: fracao,
            limiar:
              nivel === "critico"
                ? limiares.semConferenciaCritico
                : limiares.semConferenciaAviso,
          },
        ),
      );
    }
  }

  // Divergências PNCP × origem em alta.
  const taxa = origem.taxaDeDivergencia;

  if (taxa !== null && origem.divergencias >= limiares.divergenciaMinima) {
    const referencia = mediana(
      anteriores
        .slice(0, limiares.execucoesDeReferencia)
        .map((anterior) => anterior?.origem?.taxaDeDivergencia)
        .filter((valor) => typeof valor === "number"),
    );

    if (taxa > limiares.divergenciaCritica) {
      alertas.push(
        alerta(
          "divergencias_em_alta",
          "critico",
          `${origem.divergencias} de ${origem.confirmados} editais confirmados na origem (${porcentagem(taxa)}) divergem do PNCP.`,
          { valor: taxa, limiar: limiares.divergenciaCritica },
        ),
      );
    } else if (
      referencia !== null &&
      taxa > referencia * limiares.divergenciaMultiplo
    ) {
      alertas.push(
        alerta(
          "divergencias_em_alta",
          "aviso",
          `A taxa de divergência PNCP × origem subiu para ${porcentagem(taxa)} (mediana das últimas execuções: ${porcentagem(referencia)}).`,
          { valor: taxa, limiar: referencia * limiares.divergenciaMultiplo },
        ),
      );
    }
  }

  // Cobertura da verificação na origem, só onde o Shoyu lê.
  for (const plataforma of cobertura) {
    if (
      !plataforma.integrada ||
      plataforma.abertos < limiares.coberturaMinimoDeAbertos
    ) {
      continue;
    }

    const nivel =
      plataforma.cobertura < limiares.coberturaCritica
        ? "critico"
        : plataforma.cobertura < limiares.coberturaAviso
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "cobertura_caiu",
          nivel,
          `${plataforma.plataforma}: só ${plataforma.verificadosNaOrigem} de ${plataforma.abertos} editais abertos (${porcentagem(plataforma.cobertura)}) têm a fase confirmada na origem.`,
          {
            valor: plataforma.cobertura,
            limiar:
              nivel === "critico"
                ? limiares.coberturaCritica
                : limiares.coberturaAviso,
          },
        ),
      );
    }
  }

  return alertas;
}

// O que o /api/v1/status mostra: os indicadores de agora, os alertas e os
// limiares usados.
async function qualidade() {
  const [indicadores, anteriores] = await Promise.all([
    indicadoresDeQualidade(),
    historico(),
  ]);

  return {
    indicadores,
    alertas: avaliarAlertas(indicadores, anteriores),
    limiares: LIMIARES,
  };
}

exports.LIMIARES = LIMIARES;
exports.avaliarAlertas = avaliarAlertas;
exports.indicadoresDeQualidade = indicadoresDeQualidade;
exports.historico = historico;
exports.registrarNaColeta = registrarNaColeta;
exports.qualidade = qualidade;
exports.motivosDeExclusao = motivosDeExclusao;
exports.consultaDosAbertosPeloPrazo = consultaDosAbertosPeloPrazo;
exports.indicadoresDoFeed = indicadoresDoFeed;
exports.confirmacoesNaOrigem = confirmacoesNaOrigem;
