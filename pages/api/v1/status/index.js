import { CABECALHO_BANCO_DE_TESTE } from "infra/ambiente-de-teste.js";
import database from "infra/database.js";
import coleta from "models/coleta.js";
import estadoDoFeed from "models/estado-do-feed.js";
import monitoramento from "models/monitoramento.js";

async function status(request, response) {
  if (process.env.SHOYU_MODO_DE_TESTE === "1") {
    response.setHeader(CABECALHO_BANCO_DE_TESTE, process.env.POSTGRES_DB || "");
  }
  const versao = await database.query("SHOW server_version;");
  const conexoesMaximas = await database.query("SHOW max_connections;");
  const conexoesAbertas = await database.query({
    text: "SELECT count(*)::int AS total FROM pg_stat_activity WHERE datname = $1;",
    values: [process.env.POSTGRES_DB],
  });

  const tamanho = await database.query(`
    SELECT pg_database_size(current_database()) AS bytes;
  `);
  const tabelas = await database.query(`
    SELECT c.relname AS tabela, pg_total_relation_size(c.oid) AS bytes
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY pg_total_relation_size(c.oid) DESC
    LIMIT 5;
  `);
  const editais = await monitoramento.indicadoresDoFeed();
  const ultimaColeta = await coleta.ultima();
  const qualidade = await monitoramento.qualidade();
  response.status(200).json({
    atualizadoEm: new Date().toISOString(),
    dependencias: {
      banco: {
        versao: versao.rows[0].server_version,
        conexoesMaximas: parseInt(conexoesMaximas.rows[0].max_connections),
        conexoesAbertas: conexoesAbertas.rows[0].total,
        // Tamanho lógico e tabelas maiores: o armazenamento do Neon soma
        // o histórico por cima, então este número perto do limite do plano
        // gratuito já é sinal de aperto (docs/banco-neon.md).
        tamanhoMb:
          Math.round((Number(tamanho.rows[0].bytes) / 1048576) * 10) / 10,
        tabelasMaiores: tabelas.rows.map((linha) => ({
          tabela: linha.tabela,
          mb: Math.round((Number(linha.bytes) / 1048576) * 10) / 10,
        })),
      },
    },
    editais,
    ultimaColeta,
    ultimaRevalidacao: await coleta.ultimaRevalidacao(),
    // Indicadores, alertas e limiares da qualidade do feed (issue #6).
    qualidade,
    feed: estadoDoFeed.avaliarFeed({
      editais,
      qualidade,
      coleta: ultimaColeta,
    }),
  });
}

export default status;
