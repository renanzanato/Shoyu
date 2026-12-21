// Inventário somente leitura do banco de produção no Neon, com uma
// prova de escrita em transação desfeita no fim. Serve para decidir
// liberação de espaço sem pagar e sem apagar dado no escuro: mostra
// tamanho lógico, tabelas e índices maiores, linhas mortas, índices
// sem uso, o bruto do PNCP que sobrou, as últimas coletas e a
// conferência na origem por plataforma. Uso manual com
// DATABASE_URL_UNPOOLED no ambiente, nunca com o valor no chat.
const { Client } = require("pg");

function mb(bytes) {
  return (Number(bytes) / 1048576).toFixed(1) + " MB";
}

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) {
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
    const banco = await cliente.query(
      "SELECT pg_database_size(current_database()) AS bytes, now() AS agora",
    );
    console.log("## Inventário do Neon (somente leitura)");
    console.log("");
    console.log(
      "- Medido em " +
        new Date(banco.rows[0].agora).toISOString() +
        "; banco lógico: " +
        mb(banco.rows[0].bytes) +
        " (" +
        banco.rows[0].bytes +
        " bytes). O armazenamento do Neon soma o histórico da janela de 6 horas por cima disso.",
    );

    const tabelas = await cliente.query(`
      SELECT c.relname AS tabela,
        pg_total_relation_size(c.oid) AS total,
        pg_relation_size(c.oid) AS dados,
        pg_indexes_size(c.oid) AS indices,
        coalesce(s.n_live_tup, 0) AS vivas,
        coalesce(s.n_dead_tup, 0) AS mortas,
        s.last_autovacuum, s.last_vacuum
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY pg_total_relation_size(c.oid) DESC
      LIMIT 15
    `);
    console.log("");
    console.log("### Tabelas maiores");
    console.log("");
    console.log(
      "| Tabela | Total | Dados | Índices | Vivas | Mortas | Último autovacuum |",
    );
    console.log("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
    for (const t of tabelas.rows) {
      console.log(
        "| " +
          t.tabela +
          " | " +
          mb(t.total) +
          " | " +
          mb(t.dados) +
          " | " +
          mb(t.indices) +
          " | " +
          t.vivas +
          " | " +
          t.mortas +
          " | " +
          (t.last_autovacuum
            ? new Date(t.last_autovacuum).toISOString()
            : "nunca") +
          " |",
      );
    }

    const indices = await cliente.query(`
      SELECT i.relname AS indice, t.relname AS tabela,
        pg_relation_size(i.oid) AS bytes,
        coalesce(s.idx_scan, 0) AS leituras,
        x.indisunique AS unico, x.indisprimary AS primario
      FROM pg_index x
      JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_class t ON t.oid = x.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = i.oid
      WHERE n.nspname = 'public'
      ORDER BY pg_relation_size(i.oid) DESC
      LIMIT 15
    `);
    console.log("");
    console.log("### Índices maiores");
    console.log("");
    console.log("| Índice | Tabela | Tamanho | Leituras | Único/primário |");
    console.log("| --- | --- | ---: | ---: | --- |");
    for (const i of indices.rows) {
      console.log(
        "| " +
          i.indice +
          " | " +
          i.tabela +
          " | " +
          mb(i.bytes) +
          " | " +
          i.leituras +
          " | " +
          (i.unico || i.primario ? "sim" : "não") +
          " |",
      );
    }

    console.log("");
    console.log("### Bruto do PNCP que sobrou");
    console.log("");
    for (const tabela of [
      "editais",
      "arquivos",
      "resultados_dos_itens",
      "atos_da_compra",
    ]) {
      const r = await cliente.query(
        "SELECT count(*)::bigint AS linhas, coalesce(sum(pg_column_size(dados_pncp)), 0)::bigint AS bytes FROM " +
          tabela,
      );
      console.log(
        "- " +
          tabela +
          ": " +
          r.rows[0].linhas +
          " linhas, " +
          mb(r.rows[0].bytes),
      );
    }

    const coletas = await cliente.query(`
      SELECT modo, iniciada_em, finalizada_em, interrompida, erros,
        total_paginas, paginas_coletadas
      FROM coletas ORDER BY iniciada_em DESC LIMIT 10
    `);
    console.log("");
    console.log("### Últimas coletas");
    console.log("");
    for (const c of coletas.rows) {
      console.log(
        "- " +
          c.modo +
          " iniciada " +
          new Date(c.iniciada_em).toISOString() +
          ", finalizada " +
          (c.finalizada_em ? new Date(c.finalizada_em).toISOString() : "não") +
          ", interrompida " +
          c.interrompida +
          ", erros " +
          c.erros +
          ", páginas " +
          c.paginas_coletadas +
          "/" +
          c.total_paginas,
      );
    }

    const origem = await cliente.query(`
      SELECT plataforma, estado, coalesce(motivo, '-') AS motivo,
        count(*)::int AS total,
        count(*) FILTER (WHERE conferido_em >= now() - interval '24 hours')::int AS ultimas_24h,
        count(*) FILTER (WHERE valido_ate > now())::int AS validas
      FROM conferencias_na_origem
      GROUP BY plataforma, estado, motivo
      ORDER BY plataforma, total DESC
    `);
    console.log("");
    console.log("### Conferência na origem por plataforma, estado e motivo");
    console.log("");
    for (const o of origem.rows) {
      console.log(
        "- " +
          o.plataforma +
          " / " +
          o.estado +
          " / " +
          o.motivo +
          ": total " +
          o.total +
          ", últimas 24h " +
          o.ultimas_24h +
          ", válidas " +
          o.validas,
      );
    }

    const portal = await cliente.query(`
      SELECT count(*)::int AS abertos,
        count(*) FILTER (
          WHERE c.estado IN ('aceitando', 'nao_aceitando')
            AND c.valido_ate > now()
        )::int AS verificados_validos,
        count(*) FILTER (WHERE c.conferido_em >= now() - interval '24 hours')::int AS tentados_24h
      FROM editais e
      LEFT JOIN conferencias_na_origem c ON c.edital_id = e.id
      WHERE e.link_sistema_origem ILIKE '%portaldecompraspublicas.com.br%'
        AND (e.data_encerramento_proposta IS NULL
          OR e.data_encerramento_proposta >= now())
    `);
    const p = portal.rows[0];
    console.log("");
    console.log(
      "- Portal de Compras Públicas, abertos pelo prazo: " +
        p.abertos +
        "; verificados válidos: " +
        p.verificados_validos +
        " (" +
        (p.abertos > 0
          ? ((p.verificados_validos / p.abertos) * 100).toFixed(1)
          : "0.0") +
        "%); tentados nas últimas 24h: " +
        p.tentados_24h +
        ".",
    );

    console.log("");
    try {
      await cliente.query("BEGIN");
      await cliente.query(
        "CREATE TABLE _prova_escrita_neon (id int, texto text)",
      );
      await cliente.query(
        "INSERT INTO _prova_escrita_neon SELECT g, repeat('x', 100) FROM generate_series(1, 1000) g",
      );
      const prova = await cliente.query(
        "SELECT count(*)::int AS total FROM _prova_escrita_neon",
      );
      await cliente.query("ROLLBACK");
      console.log(
        "- Prova de escrita: inseriu e leu " +
          prova.rows[0].total +
          " linhas em transação desfeita (rollback). Escrita que aumenta o banco está aceita.",
      );
    } catch (erro) {
      await cliente.query("ROLLBACK").catch(() => {});
      console.log("- Prova de escrita FALHOU: " + erro.message);
    }
  } finally {
    await cliente.end();
  }
}

main().catch((erro) => {
  console.error(erro.message);
  process.exitCode = 1;
});
