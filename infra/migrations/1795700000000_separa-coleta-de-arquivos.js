// Separa a coleta de arquivos da coleta de itens (issue #38): na Onda 2 de
// hidratação de detalhes, editais em que anexos não alteram a Elegibilidade
// (e fora da fila prioritária) adiam a busca de arquivos, preenchendo apenas
// detalhes_coletados_em e deixando arquivos_coletados_em vazio para hidratação
// sob demanda ao abrir o detalhe.
exports.up = (pgm) => {
  pgm.addColumn("editais", {
    arquivos_coletados_em: { type: "timestamptz" },
  });

  // Editais já hidratados antes desta mudança tiveram itens e arquivos
  // coletados juntos.
  pgm.sql(`
    UPDATE editais
    SET arquivos_coletados_em = detalhes_coletados_em
    WHERE detalhes_coletados_em IS NOT NULL;
  `);

  pgm.sql(`
    CREATE INDEX editais_detalhes_pendentes_idx
    ON editais (data_encerramento_proposta ASC NULLS LAST, id)
    WHERE detalhes_coletados_em IS NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql("DROP INDEX IF EXISTS editais_detalhes_pendentes_idx;");
  pgm.dropColumn("editais", "arquivos_coletados_em");
};
