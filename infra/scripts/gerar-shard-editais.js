// Shard estático comprimido dos editais abertos (issue #164): índice leve
// em JSONL com gzip, um registro por edital aberto, só com os campos de
// busca e filtro. É a prova da rota sem banco de editais: o shard inteiro
// cabe em armazenamento de objetos gratuito e a consulta pode rodar sem
// Postgres; o detalhe vem do PNCP sob demanda pelo numero_controle_pncp.
// Uso: DATABASE_URL_UNPOOLED=... node infra/scripts/gerar-shard-editais.js [saida.jsonl.gz]
// Sem saída, só mede e imprime tamanho bruto, comprimido e por edital.
const fs = require("node:fs");
const zlib = require("node:zlib");
const { Client } = require("pg");

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("Defina DATABASE_URL_UNPOOLED no ambiente.");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(`
      SELECT numero_controle_pncp, objeto_compra, orgao_razao_social,
             unidade_uf_sigla, unidade_municipio_nome, modalidade_id,
             valor_total_estimado, data_encerramento_proposta,
             link_sistema_origem, ramos
      FROM editais
      WHERE data_encerramento_proposta >= now()
      ORDER BY data_encerramento_proposta;
    `);
    const jsonl = rows.map((linha) => JSON.stringify(linha)).join("\n");
    const comprimido = zlib.gzipSync(jsonl, { level: 9 });
    const saida = process.argv[2];
    if (saida) fs.writeFileSync(saida, comprimido);
    console.log(
      JSON.stringify({
        editaisAbertos: rows.length,
        brutoMb: Math.round((Buffer.byteLength(jsonl) / 1048576) * 100) / 100,
        comprimidoMb: Math.round((comprimido.length / 1048576) * 100) / 100,
        bytesPorEditalComprimido: rows.length
          ? Math.round(comprimido.length / rows.length)
          : 0,
        arquivo: saida || null,
      }),
    );
  } finally {
    await client.end();
  }
}

main().catch((erro) => {
  console.error(erro.message);
  process.exit(1);
});
