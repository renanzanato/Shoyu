const database = require("../infra/database.js");
const origem = require("../infra/origem.js");
const faseNaOrigem = require("./fase-na-origem.js");
const confirmacaoNaOrigem = require("./confirmacao-na-origem.js");
const plataformas = require("./plataformas.js");

// Abre a página dos editais nas plataformas de origem que o Shoyu lê
// (models/fase-na-origem.js) e guarda o que encontrou (tabela
// conferencias_na_origem). Roda a cada hora, depois da coleta do PNCP
// (pages/api/v1/cron, modo "origem"); a busca e a elegibilidade usam a
// confirmação enquanto ela vale (models/confirmacao-na-origem.js).
//
// A tentativa fica separada da confirmação: toda rodada grava a tentativa
// (conferido_em, tentativa_resultado, erro), mas só uma resposta conclusiva
// ("aceitando" ou "nao_aceitando") troca a confirmação. Um timeout não
// apaga um "HOMOLOGADO" que ainda vale.

// Conferida há menos que isso, a página fica para a próxima rodada (a não
// ser que o PNCP tenha republicado o edital depois da conferência).
const INTERVALO_ENTRE_CONFERENCIAS = "1 hour";
// Depois do prazo do PNCP, a origem ainda é conferida por uns dias: o
// prazo dela pode ser outro (caso F da amostra de 19/11/2026).
const DIAS_DEPOIS_DO_PRAZO = 7;
// situacaoCompraId do PNCP: revogada e anulada não voltam.
const SITUACOES_SEM_VOLTA = [2, 3];
// Respostas em que a página foi lida e não mostra "recebendo propostas":
// derrubam um "aceitando" anterior. Falha de rede não derruba: não diz
// nada sobre a plataforma, e o "aceitando" vence sozinho em 3 h.
const LEU_E_NAO_CONFIRMOU = [
  "formato_desconhecido",
  "fase_desconhecida",
  "pagina_de_outro_processo",
  "identidade_nao_conferida",
];

const NA_PLATAFORMA_LIDA = plataformas.condicaoSqlIntegrada(
  "editais.link_sistema_origem",
);
const REPUBLICADO_DEPOIS_DA_CONFERENCIA = `(
  conferencias_na_origem.confirmado_em IS NOT NULL
  AND editais.data_atualizacao_global > conferencias_na_origem.confirmado_em
  AND editais.data_atualizacao_global > conferencias_na_origem.conferido_em
)`;

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// As condições dos editais a conferir. `numerosDeControle` (opcional)
// restringe a esses editais.
function condicoesDosPendentes(numerosDeControle) {
  const condicoes = [
    NA_PLATAFORMA_LIDA,
    `(
      editais.situacao_compra_id IS NULL
      OR editais.situacao_compra_id NOT IN (${SITUACOES_SEM_VOLTA.join(", ")})
    )`,
    `(
      editais.data_encerramento_proposta IS NULL
      OR editais.data_encerramento_proposta
        >= now() - interval '${DIAS_DEPOIS_DO_PRAZO} days'
    )`,
    `(
      conferencias_na_origem.conferido_em IS NULL
      OR conferencias_na_origem.conferido_em
        < now() - interval '${INTERVALO_ENTRE_CONFERENCIAS}'
      OR ${REPUBLICADO_DEPOIS_DA_CONFERENCIA}
    )`,
  ];
  const valores = [];

  if (numerosDeControle) {
    valores.push(numerosDeControle);
    condicoes.push(`editais.numero_controle_pncp = ANY($${valores.length})`);
  }

  return { condicoes, valores };
}

async function pendentes({ limite, numerosDeControle }) {
  const { condicoes, valores } = condicoesDosPendentes(numerosDeControle);
  const deOnde = `
    FROM editais
    LEFT JOIN conferencias_na_origem
      ON conferencias_na_origem.edital_id = editais.id
    WHERE ${condicoes.join("\n      AND ")}
  `;

  // Nunca conferidos primeiro, depois os que o PNCP republicou depois da
  // confirmação, depois os conferidos há mais tempo; no empate, o prazo
  // mais próximo.
  const lote = await database.query({
    text: `
      SELECT editais.id, editais.link_sistema_origem,
        editais.numero_compra, editais.processo
      ${deOnde}
      ORDER BY conferencias_na_origem.conferido_em IS NULL DESC,
        coalesce(${REPUBLICADO_DEPOIS_DA_CONFERENCIA}, false) DESC,
        conferencias_na_origem.conferido_em ASC NULLS FIRST,
        editais.data_encerramento_proposta ASC NULLS LAST, editais.id
      LIMIT $${valores.length + 1};
    `,
    values: [...valores, limite],
  });
  const contagem = await database.query({
    text: `SELECT count(*)::int AS total ${deOnde};`,
    values: valores,
  });

  return {
    lote: lote.rows,
    total: contagem.rows[0].total,
  };
}

// Resposta conclusiva: a confirmação nova substitui a anterior.
async function guardarConfirmacao(editalId, link, lida, { agora, urlFinal }) {
  await database.query({
    text: `
      INSERT INTO conferencias_na_origem (
        edital_id, plataforma, url, url_final, conferido_em,
        tentativa_resultado, erro, estado, fase, texto, encerramento, motivo,
        confirmado_em, valido_ate
      )
      VALUES ($1, $2, $3, $4, $5, 'confirmado', NULL, $6, $7, $8, $9, $10, $5, $11)
      ON CONFLICT (edital_id) DO UPDATE SET
        plataforma = EXCLUDED.plataforma,
        url = EXCLUDED.url,
        url_final = EXCLUDED.url_final,
        conferido_em = EXCLUDED.conferido_em,
        tentativa_resultado = EXCLUDED.tentativa_resultado,
        erro = NULL,
        estado = EXCLUDED.estado,
        fase = EXCLUDED.fase,
        texto = EXCLUDED.texto,
        encerramento = EXCLUDED.encerramento,
        motivo = EXCLUDED.motivo,
        confirmado_em = EXCLUDED.confirmado_em,
        valido_ate = EXCLUDED.valido_ate;
    `,
    values: [
      editalId,
      plataformas.identificarIntegrada(link).id,
      link,
      urlFinal,
      agora,
      lida.estado,
      lida.fase,
      lida.texto,
      lida.encerramento,
      lida.motivo,
      confirmacaoNaOrigem.validoAte(lida, agora),
    ],
  });
}

// Resposta inconclusiva: só a tentativa muda. A confirmação anterior fica,
// menos o "aceitando" quando a página foi lida e não confirmou mais.
async function guardarTentativa(
  editalId,
  link,
  { motivo, texto = null, erro = null, urlFinal = null },
  { agora },
) {
  const derrubaAceitando = LEU_E_NAO_CONFIRMOU.includes(motivo);

  await database.query({
    text: `
      INSERT INTO conferencias_na_origem (
        edital_id, plataforma, url, url_final, conferido_em,
        tentativa_resultado, erro, estado, fase, texto, encerramento, motivo
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'nao_confirmado', 'desconhecida', $8, NULL, $6)
      ON CONFLICT (edital_id) DO UPDATE SET
        plataforma = EXCLUDED.plataforma,
        url = EXCLUDED.url,
        url_final = EXCLUDED.url_final,
        conferido_em = EXCLUDED.conferido_em,
        tentativa_resultado = EXCLUDED.tentativa_resultado,
        erro = EXCLUDED.erro,
        estado = CASE
          WHEN conferencias_na_origem.confirmado_em IS NULL
            OR ($9 AND conferencias_na_origem.estado = 'aceitando')
            THEN 'nao_confirmado'
          ELSE conferencias_na_origem.estado
        END,
        fase = CASE
          WHEN conferencias_na_origem.confirmado_em IS NULL
            OR ($9 AND conferencias_na_origem.estado = 'aceitando')
            THEN 'desconhecida'
          ELSE conferencias_na_origem.fase
        END,
        texto = CASE
          WHEN conferencias_na_origem.confirmado_em IS NULL
            OR ($9 AND conferencias_na_origem.estado = 'aceitando')
            THEN EXCLUDED.texto
          ELSE conferencias_na_origem.texto
        END,
        encerramento = CASE
          WHEN conferencias_na_origem.confirmado_em IS NULL
            OR ($9 AND conferencias_na_origem.estado = 'aceitando')
            THEN NULL
          ELSE conferencias_na_origem.encerramento
        END,
        motivo = CASE
          WHEN conferencias_na_origem.confirmado_em IS NULL
            OR ($9 AND conferencias_na_origem.estado = 'aceitando')
            THEN EXCLUDED.motivo
          ELSE conferencias_na_origem.motivo
        END,
        confirmado_em = CASE
          WHEN $9 AND conferencias_na_origem.estado = 'aceitando' THEN NULL
          ELSE conferencias_na_origem.confirmado_em
        END,
        valido_ate = CASE
          WHEN $9 AND conferencias_na_origem.estado = 'aceitando' THEN NULL
          ELSE conferencias_na_origem.valido_ate
        END;
    `,
    values: [
      editalId,
      plataformas.identificarIntegrada(link).id,
      link,
      urlFinal,
      agora,
      motivo,
      erro,
      texto,
      derrubaAceitando,
    ],
  });
}

function contar(contagem, chave) {
  contagem[chave] = (contagem[chave] ?? 0) + 1;
}

// Confere até `limite` editais, um de cada vez, com `pausaMs` entre uma
// página e outra. A plataforma que pedir para esperar (limite de consulta)
// fica fora do resto da rodada. Devolve { conferidos, estados: {
// aceitando: n, ... }, motivos: { timeout: n, ... }, adiados, proximo,
// restantes }.
async function conferir({
  limite = 100,
  pausaMs = 1000,
  esperar = esperarDeVerdade,
  numerosDeControle,
  agora = () => new Date(),
} = {}) {
  const { lote, total } = await pendentes({ limite, numerosDeControle });
  const estados = {};
  const motivos = {};
  const pausadas = new Set();
  let conferidos = 0;
  let adiados = 0;

  for (const edital of lote) {
    const link = edital.link_sistema_origem.trim();
    const { id: plataforma } = plataformas.identificarIntegrada(link);

    if (pausadas.has(plataforma)) {
      adiados++;
      continue;
    }

    if (conferidos > 0) await esperar(pausaMs);

    const momento = agora();
    let baixada;

    conferidos++;

    try {
      baixada = await origem.baixar(link);
    } catch (falha) {
      const motivo = falha.motivo ?? "link_indisponivel";

      if (motivo === "limite_de_consulta") pausadas.add(plataforma);

      await guardarTentativa(
        edital.id,
        link,
        { motivo, erro: falha.message },
        { agora: momento },
      );
      contar(estados, "nao_confirmado");
      contar(motivos, motivo);
      continue;
    }

    const lida = faseNaOrigem.ler(link, baixada.html, {
      edital,
      agora: momento,
    });

    if (lida.estado === "nao_confirmado") {
      await guardarTentativa(
        edital.id,
        link,
        { motivo: lida.motivo, texto: lida.texto, urlFinal: baixada.urlFinal },
        { agora: momento },
      );
      contar(motivos, lida.motivo);
    } else {
      await guardarConfirmacao(edital.id, link, lida, {
        agora: momento,
        urlFinal: baixada.urlFinal,
      });
    }

    contar(estados, lida.estado);
  }

  const restantes = Math.max(total - conferidos, 0);

  return {
    conferidos,
    estados,
    motivos,
    adiados,
    proximo: restantes > 0 && conferidos > 0 ? { continuar: true } : null,
    restantes,
  };
}

exports.conferir = conferir;
