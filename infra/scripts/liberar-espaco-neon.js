// Libera espaço no Neon gratuito (1 GB) sem apagar dado útil.
// O que sai é só o JSON bruto do PNCP duplicado nas colunas
// normalizadas: editais, arquivos e resultados viram {}, e os atos
// guardam só niFornecedor, a única chave que o catálogo lê de lá.
// Itens já guardam só temResultado/situacaoCompraItem e ficam como
// estão. O bruto continua recuperável na fonte pública pelo
// numero_controle_pncp. Uso:
//   node infra/scripts/liberar-espaco-neon.js          (dry-run)
//   node infra/scripts/liberar-espaco-neon.js aplicar  (aplica)
// Aplicar exige backup antes (o workflow faz pg_dump e guarda o
// artefato) e o rollback é restaurar esse dump ou o ponto no tempo
// do Neon (janela de 6 horas no plano gratuito).
const { Client } = require("pg");

const LIMPEZAS = [
  {
    tabela: "editais",
    sql: "UPDATE editais SET dados_pncp = \u0027{}\u0027::jsonb WHERE dados_pncp <> \u0027{}\u0027::jsonb",
  },
  {
    tabela: "arquivos",
    sql: "UPDATE arquivos SET dados_pncp = \u0027{}\u0027::jsonb WHERE dados_pncp <> \u0027{}\u0027::jsonb",
  },
  {
    tabela: "resultados_dos_itens",
    sql: "UPDATE resultados_dos_itens SET dados_pncp = \u0027{}\u0027::jsonb WHERE dados_pncp <> \u0027{}\u0027::jsonb",
  },
  {
    tabela: "atos_da_compra",
    sql: "UPDATE atos_da_compra SET dados_pncp = jsonb_build_object(\u0027niFornecedor\u0027, dados_pncp->\u0027niFornecedor\u0027) WHERE dados_pncp - \u0027niFornecedor\u0027 <> \u0027{}\u0027::jsonb",
  },
];

async function medir(cliente) {
  const linhas = [];
  for (const { tabela } of LIMPEZAS) {
    const r = await cliente.query(
      "SELECT count(*)::bigint AS linhas, coalesce(sum(pg_column_size(dados_pncp)), 0)::bigint AS bytes FROM " +
        tabela,
    );
    linhas.push({ tabela, ...r.rows[0] });
  }
  const total = await cliente.query(
    "SELECT pg_size_pretty(pg_database_size(current_database())) AS banco",
  );
  return { linhas, banco: total.rows[0].banco };
}

async function inventario(cliente) {
  const tabelas = await cliente.query(`
    SELECT c.relname AS tabela, pg_total_relation_size(c.oid) AS total,
      coalesce(s.n_live_tup, 0) AS vivas, coalesce(s.n_dead_tup, 0) AS mortas
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY pg_total_relation_size(c.oid) DESC
    LIMIT 10
  `);
  console.log("Tabelas maiores (total, vivas, mortas):");
  for (const t of tabelas.rows) {
    console.log(
      "  " +
        t.tabela +
        ": " +
        (Number(t.total) / 1048576).toFixed(1) +
        " MB, " +
        t.vivas +
        " vivas, " +
        t.mortas +
        " mortas",
    );
  }
  try {
    await cliente.query("BEGIN");
    await cliente.query(
      "CREATE TABLE _prova_escrita_neon (id int, texto text)",
    );
    await cliente.query(
      "INSERT INTO _prova_escrita_neon SELECT g, repeat('x', 100) FROM generate_series(1, 1000) g",
    );
    await cliente.query("ROLLBACK");
    console.log(
      "Prova de escrita: inseriu 1000 linhas em transação desfeita; escrita que aumenta o banco está aceita.",
    );
  } catch (erro) {
    await cliente.query("ROLLBACK").catch(() => {});
    console.log("Prova de escrita FALHOU: " + erro.message);
  }
}

function mostrar(rotulo, medicao) {
  console.log(rotulo + " (banco: " + medicao.banco + ")");
  for (const l of medicao.linhas) {
    console.log(
      "  " +
        l.tabela +
        ": " +
        l.linhas +
        " linhas, dados_pncp = " +
        (Number(l.bytes) / 1048576).toFixed(1) +
        " MB",
    );
  }
}

async function main() {
  const aplicar = process.argv[2] === "aplicar";
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (url === undefined || url === "") {
    console.error("DATABASE_URL_UNPOOLED ausente; nada foi feito.");
    process.exitCode = 1;
    return;
  }
  const local = url.includes("localhost") || url.includes("127.0.0.1");
  const cliente = new Client({
    connectionString: url,
    ssl: local ? undefined : { rejectUnauthorized: false },
  });
  await cliente.connect();
  try {
    mostrar(
      aplicar ? "Antes" : "Dry-run: nada será alterado",
      await medir(cliente),
    );
    await inventario(cliente);
    if (aplicar === false) return;
    // No limite do Neon, um UPDATE grande falha inteiro ao tentar
    // estender o arquivo. Derruba o índice de busca para abrir
    // respiro, enxuga em lotes com VACUUM entre eles e recria o
    // índice no fim.
    await cliente.query("DROP INDEX IF EXISTS editais_busca_idx");
    await cliente.query("DROP INDEX IF EXISTS editais_busca_index");
    try {
      for (const { tabela, sql } of LIMPEZAS) {
        const condicao = sql.slice(sql.indexOf(" WHERE ") + 7);
        const atribuicao = sql.slice(
          sql.indexOf(" SET ") + 5,
          sql.indexOf(" WHERE "),
        );
        let total = 0;
        for (;;) {
          const r = await cliente.query(
            "UPDATE " +
              tabela +
              " SET " +
              atribuicao +
              " WHERE ctid IN (SELECT ctid FROM " +
              tabela +
              " WHERE " +
              condicao +
              " LIMIT 2000)",
          );
          total += r.rowCount;
          if (r.rowCount === 0) break;
          await cliente.query("VACUUM " + tabela);
        }
        console.log(tabela + ": " + total + " linhas enxugadas");
      }
    } finally {
      await cliente
        .query(
          "CREATE INDEX IF NOT EXISTS editais_busca_idx ON editais USING gin (busca)",
        )
        .catch((erro) =>
          console.error("índice de busca não recriado: " + erro.message),
        );
    }
    mostrar("Depois", await medir(cliente));
    console.log(
      "O Neon devolve o espaço do histórico em até 6 horas; VACUUM FULL não é usado porque reescreve a tabela e incha o histórico.",
    );
  } finally {
    await cliente.end();
  }
}

main().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});
