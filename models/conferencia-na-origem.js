const database = require("../infra/database.js");
const origem = require("../infra/origem.js");
const faseNaOrigem = require("./fase-na-origem.js");

// Abre a página dos editais nas plataformas de origem que o Shoyu lê
// (models/fase-na-origem.js) e guarda a fase encontrada (tabela
// conferencias_na_origem). Roda a cada hora, depois da coleta do PNCP
// (pages/api/v1/cron, modo "origem"); a busca usa a conferência recente
// (models/filtro.js).

// Conferida há menos que isso, a página fica para a próxima rodada.
const INTERVALO_ENTRE_CONFERENCIAS = "1 hour";
// Depois do prazo do PNCP, a origem ainda é conferida por uns dias: o
// prazo dela pode ser outro (caso F da amostra de 19/11/2026).
const DIAS_DEPOIS_DO_PRAZO = 7;
// situacaoCompraId do PNCP: revogada e anulada não voltam.
const SITUACOES_SEM_VOLTA = [2, 3];

const DOMINIOS_EM_REGEX = faseNaOrigem.DOMINIOS.map((dominio) =>
  dominio.replaceAll(".", "\\."),
).join("|");
const NA_PLATAFORMA_LIDA = `coalesce(editais.link_sistema_origem, '') ~* '^https?://([^/?#:@]*\\.)?(${DOMINIOS_EM_REGEX})([/:?#]|$)'`;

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

  // Nunca conferidos primeiro, depois os conferidos há mais tempo; no
  // empate, o prazo mais próximo.
  const lote = await database.query({
    text: `
      SELECT editais.id, editais.link_sistema_origem
      ${deOnde}
      ORDER BY conferencias_na_origem.conferido_em ASC NULLS FIRST,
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
    restantes: Math.max(contagem.rows[0].total - lote.rows.length, 0),
  };
}

async function guardar(editalId, link, lida, erro) {
  await database.query({
    text: `
      INSERT INTO conferencias_na_origem
        (edital_id, conferido_em, plataforma, url, fase, texto, encerramento, erro)
      VALUES ($1, now(), $2, $3, $4, $5, $6, $7)
      ON CONFLICT (edital_id) DO UPDATE SET
        conferido_em = EXCLUDED.conferido_em,
        plataforma = EXCLUDED.plataforma,
        url = EXCLUDED.url,
        fase = EXCLUDED.fase,
        texto = EXCLUDED.texto,
        encerramento = EXCLUDED.encerramento,
        erro = EXCLUDED.erro;
    `,
    values: [
      editalId,
      faseNaOrigem.plataforma(link).id,
      link,
      lida.fase,
      lida.texto,
      lida.encerramento,
      erro,
    ],
  });
}

// Confere até `limite` editais, um de cada vez, com `pausaMs` entre uma
// página e outra. Devolve { conferidos, fases: { aberta: n, ... },
// restantes }.
async function conferir({
  limite = 100,
  pausaMs = 1000,
  esperar = esperarDeVerdade,
  numerosDeControle,
} = {}) {
  const { lote, restantes } = await pendentes({ limite, numerosDeControle });
  const fases = {};

  for (const [indice, { id, link_sistema_origem: link }] of lote.entries()) {
    if (indice > 0) await esperar(pausaMs);

    let lida;
    let erro = null;

    try {
      lida = faseNaOrigem.ler(link, await origem.baixar(link));
    } catch (falha) {
      lida = { fase: "desconhecida", texto: null, encerramento: null };
      erro = falha.message;
    }

    await guardar(id, link, lida, erro);
    fases[lida.fase] = (fases[lida.fase] ?? 0) + 1;
  }

  return { conferidos: lote.length, fases, restantes };
}

exports.conferir = conferir;
