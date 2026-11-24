// Ferramenta de medição (não é código da aplicação): sorteia uma amostra
// estratificada do que o feed mostra agora (issue #6), para conferir com
// comparar-amostra.mjs se o que o Shoyu recomenda está de fato aberto.
//
// Estratos: modalidade × plataforma de origem, as mais frequentes no feed
// (pregão eletrônico, concorrência eletrônica, dispensa, credenciamento ×
// Compras.gov.br, BLL/BNC, Portal de Compras Públicas, sem link, outras).
// O sorteio é reprodutível: ordena por md5(número de controle || semente).
//
// Uso (banco no ar e coleta em dia):
//   node --env-file=.env.development docs/qualidade-do-feed/amostra-do-feed.mjs \
//     docs/qualidade-do-feed/AAAA-MM-DD-amostra-do-feed.json [por_estrato] [semente]
//
// Depois:
//   node --env-file=.env.development docs/qualidade-do-feed/comparar-amostra.mjs \
//     docs/qualidade-do-feed/AAAA-MM-DD-amostra-do-feed.json \
//     docs/qualidade-do-feed/AAAA-MM-DD-registro-do-feed.json
//   node docs/qualidade-do-feed/resumir-amostra.mjs \
//     docs/qualidade-do-feed/AAAA-MM-DD-amostra-do-feed.json \
//     docs/qualidade-do-feed/AAAA-MM-DD-registro-do-feed.json
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const database = require("../../infra/database.js");
const monitoramento = require("../../models/monitoramento.js");

const [, , saida, porEstratoTexto = "6", semente = "m2-2026"] = process.argv;
const porEstrato = Number(porEstratoTexto);

if (!saida || !Number.isInteger(porEstrato) || porEstrato < 1) {
  console.error(
    "Uso: amostra-do-feed.mjs <saida.json> [por_estrato] [semente]",
  );
  process.exit(1);
}

const resultado = await database.query({
  text: `
    WITH no_feed AS (
      SELECT abertos.numero_controle_pncp, abertos.plataforma,
        abertos.verificado_na_origem
      FROM (${monitoramento.consultaDosAbertosPeloPrazo()}) AS abertos
      WHERE abertos.motivo IS NULL
    ),
    classificados AS (
      SELECT
        no_feed.*,
        editais.modalidade_id,
        editais.modalidade_nome,
        CASE editais.modalidade_id
          WHEN 6 THEN 'pregao_eletronico'
          WHEN 4 THEN 'concorrencia_eletronica'
          WHEN 8 THEN 'dispensa'
          WHEN 12 THEN 'credenciamento'
          ELSE 'outras_modalidades'
        END AS grupo_modalidade,
        CASE
          WHEN no_feed.plataforma IN ('bll', 'bnc') THEN 'bll_bnc'
          WHEN no_feed.plataforma IN (
            'compras_gov', 'portal_de_compras_publicas', 'sem_link'
          ) THEN no_feed.plataforma
          ELSE 'outras_plataformas'
        END AS grupo_plataforma
      FROM no_feed
      JOIN editais USING (numero_controle_pncp)
    ),
    sorteados AS (
      SELECT *,
        grupo_modalidade || ':' || grupo_plataforma AS estrato,
        row_number() OVER (
          PARTITION BY grupo_modalidade, grupo_plataforma
          ORDER BY md5(numero_controle_pncp || $2)
        ) AS ordem,
        count(*) OVER (
          PARTITION BY grupo_modalidade, grupo_plataforma
        )::int AS no_estrato
      FROM classificados
    )
    SELECT estrato, numero_controle_pncp, modalidade_id, modalidade_nome,
      plataforma, verificado_na_origem, no_estrato
    FROM sorteados
    WHERE ordem <= $1
    ORDER BY estrato, ordem;
  `,
  values: [porEstrato, semente],
});

const amostra = resultado.rows.map((linha) => ({
  ...linha,
  sorteada_em: new Date().toISOString(),
  semente,
}));

fs.writeFileSync(saida, `${JSON.stringify(amostra, null, 2)}\n`);

const estratos = new Map();

for (const linha of amostra) {
  estratos.set(linha.estrato, {
    sorteados: (estratos.get(linha.estrato)?.sorteados ?? 0) + 1,
    noFeed: linha.no_estrato,
  });
}

console.error(`${amostra.length} editais em ${saida}`);
console.table(Object.fromEntries(estratos));
await database.end?.();
