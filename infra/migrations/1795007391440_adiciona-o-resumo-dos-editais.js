// Resumo do edital feito por IA (models/resumo.js), gerado uma vez na coleta
// e guardado aqui, para não gastar o limite gratuito a cada visita.
exports.up = (pgm) => {
  pgm.addColumns("editais", {
    // { o_que_compra, quantidade_principal, valor, prazo, onde }. Só o
    // o_que_compra e a quantidade_principal vêm da IA; o resto é do PNCP.
    resumo: { type: "jsonb" },
    resumo_gerado_em: { type: "timestamptz" },
    // O modelo que gerou, para saber o que refazer se ele mudar.
    resumo_modelo: { type: "text" },
    // Hash do objeto e dos itens usados para gerar o resumo. Se o edital
    // mudar, o hash muda e o resumo é feito de novo.
    resumo_hash: { type: "text" },
  });

  pgm.addColumns("coletas", {
    // Resumos feitos nesta coleta; deixados para a próxima (limite por
    // execução ou recusa da IA); e com erro (a IA respondeu fora do formato).
    resumos_gerados: { type: "integer", notNull: true, default: 0 },
    resumos_pulados: { type: "integer", notNull: true, default: 0 },
    resumos_com_erro: { type: "integer", notNull: true, default: 0 },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("coletas", [
    "resumos_gerados",
    "resumos_pulados",
    "resumos_com_erro",
  ]);
  pgm.dropColumns("editais", [
    "resumo",
    "resumo_gerado_em",
    "resumo_modelo",
    "resumo_hash",
  ]);
};
