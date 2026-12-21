const database = require("../infra/database.js");
const catalogo = require("./catalogo.js");
const edital = require("./edital.js");
const plataformas = require("./plataformas.js");
const { LIMIARES, avaliarAlertas } = require("./alertas-da-coleta.js");
const { resumirFilas } = require("./filas-da-coleta.js");
const retencao = require("./retencao.js");

// A plataforma de origem pelo domínio do link_sistema_origem, gerada a
// partir do registro canônico (models/plataformas.js).
const PLATAFORMA_DO_LINK = plataformas.expressaoSqlDaPlataforma(
  "link_sistema_origem",
);

// Indicadores da qualidade da coleta e do feed (issue #6). Tudo vem do
// banco; não chama o PNCP.
async function indicadoresDoFeed() {
  const horas = catalogo.HORAS_DE_GARANTIA;

  const [abertos, comGarantia, semGarantia, semDetalhes, plataformas, origem] =
    await Promise.all([
      edital.contarAbertos(),
      edital.contarComGarantia(horas),
      edital.contarAbertosSemGarantia(horas),
      edital.contarSemDetalhesColetados(),
      origensNoFeed(),
      catalogo.confirmacoesNaOrigem(),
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

// A confirmação nas plataformas de origem que o Shoyu lê, delegada à regra
// canônica de validade em models/catalogo.js.
function confirmacoesNaOrigem() {
  return catalogo.confirmacoesNaOrigem();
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

  return resultado.rows.map((linha) => ({
    plataforma: linha.plataforma,
    nome: plataformas.nome(linha.plataforma),
    total: linha.total,
  }));
}

// ---------------------------------------------------------------------
// Qualidade por execução da coleta (issues #6 e #39): o fornecedor ainda
// consegue mandar proposta para o que o Shoyu recomenda? Os indicadores são
// medidos ao encerramento explícito da rodada horária (registrarNaColeta, via
// /api/v1/cron?modo=qualidade após a Confirmação na origem) e na hora em
// GET /api/v1/status (qualidade). Os limiares e o que fazer em cada alerta
// estão em docs/monitoramento.md.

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

  const recentes = await database.query({
    text: "SELECT modo, iniciada_em, finalizada_em, interrompida, erros, total_registros, total_paginas, itens, chamadas FROM coletas ORDER BY iniciada_em DESC LIMIT 100",
  });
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
    filas: resumirFilas(recentes.rows),
  };
}

// Consulta SQL dos abertos pelo prazo, delegada a models/catalogo.js
// (usada pelas ferramentas de amostra em docs/qualidade-do-feed/).
function consultaDosAbertosPeloPrazo() {
  return catalogo.consultaDosAbertosPeloPrazo();
}

// Editais fora do feed por Motivo de exclusão e Cobertura de verificação na
// origem por plataforma, numa consulta coesa do catálogo.
function exclusoesECobertura() {
  return catalogo.exclusoesECobertura();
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

async function encontrarColetaAlvo(coletaId) {
  if (coletaId !== undefined && coletaId !== null) {
    const resultado = await database.query({
      text: "SELECT id FROM coletas WHERE id = $1;",
      values: [coletaId],
    });

    return resultado.rows[0]?.id ?? null;
  }

  const resultado = await database.query(`
    SELECT id
    FROM coletas
    WHERE finalizada_em IS NOT NULL
    ORDER BY finalizada_em DESC, iniciada_em DESC
    LIMIT 1;
  `);

  return resultado.rows[0]?.id ?? null;
}

// Mede os indicadores de qualidade atuais do banco e grava na linha da coleta
// (em `coletaId` ou, se omitido, na última coleta concluída). Chamado no
// encerramento explícito da rodada horária (/api/v1/cron?modo=qualidade),
// depois da Confirmação na origem. Devolve null quando a coleta alvo não
// existe; erros de banco sobem para o chamador responder 500 e repetir.
async function registrarNaColeta({ coletaId } = {}) {
  const inicio = Date.now();
  const alvoId = await encontrarColetaAlvo(coletaId);

  if (!alvoId) return null;

  // Retenção do banco quente antes de medir: edital encerrado há mais
  // de 30 dias sem vínculo vira agregado e sai do quente (issue #164).
  const retido =
    process.env.SHOYU_MODO_DE_TESTE === "1"
      ? { arquivados: 0, itens: 0, arquivos: 0 }
      : await retencao.aplicar();

  const indicadores = await indicadoresDeQualidade();

  const atualizado = await database.query({
    text: "UPDATE coletas SET qualidade = $2 WHERE id = $1 RETURNING id;",
    values: [alvoId, JSON.stringify(indicadores)],
  });

  if (atualizado.rowCount === 0) return null;

  return {
    modo: "qualidade",
    coleta_id: alvoId,
    no_feed: indicadores.exclusoes.noFeed,
    confirmados: indicadores.origem.confirmados,
    divergencias: indicadores.origem.divergencias,
    duracao_ms: Date.now() - inicio,
    retencao: retido,
    indicadores,
    proximo: null,
    restantes: 0,
  };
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

exports.registrarNaColeta = registrarNaColeta;
exports.qualidade = qualidade;
exports.consultaDosAbertosPeloPrazo = consultaDosAbertosPeloPrazo;
exports.indicadoresDoFeed = indicadoresDoFeed;
