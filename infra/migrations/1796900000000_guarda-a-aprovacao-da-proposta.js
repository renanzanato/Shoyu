// A Aprovação da Proposta (issue #88): o "aprovo" vale para uma versão.
// aprovacao guarda a versão aprovada (itens, dados da empresa, declarações
// e a versão do edital no PNCP, data_atualizacao_global), para comparar
// com a atual e dizer o que mudou. NULL: nunca aprovada.
exports.up = (pgm) => {
  pgm.addColumns("rascunhos_da_proposta", {
    aprovacao: { type: "jsonb" },
    aprovado_em: { type: "timestamptz" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("rascunhos_da_proposta", ["aprovacao", "aprovado_em"]);
};
