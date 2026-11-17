exports.up = (pgm) => {
  // Quando os itens e arquivos do edital foram buscados no PNCP. Vazio
  // significa "ainda falta buscar": é assim que a coleta sabe de quais
  // editais (novos, atualizados ou que deram erro) precisa buscar.
  pgm.addColumn("editais", {
    detalhes_coletados_em: { type: "timestamptz" },
  });

  // Quantos itens e arquivos a coleta salvou.
  pgm.addColumns("coletas", {
    itens: { type: "integer", notNull: true, default: 0 },
    arquivos: { type: "integer", notNull: true, default: 0 },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("coletas", ["itens", "arquivos"]);
  pgm.dropColumn("editais", "detalhes_coletados_em");
};
