// Os lances da disputa (issue #93): na fase de lances, o Shoyu lê em cada
// item o melhor lance, o lance da empresa, a posição dela e o valor final
// mínimo do lance automático. Uma linha por Usuário, empresa, edital e
// item, trocada a cada leitura; `endereco` é a tela da compra, onde o
// Shoyu muda o valor final mínimo quando a pessoa muda o Piso. Sem edital,
// sem lances: apagar o edital apaga junto.
exports.up = (pgm) => {
  pgm.createTable("lances_na_disputa", {
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
      primaryKey: true,
    },
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
      primaryKey: true,
    },
    edital_id: {
      type: "uuid",
      notNull: true,
      references: "editais",
      onDelete: "CASCADE",
      primaryKey: true,
    },
    numero_item: { type: "integer", notNull: true, primaryKey: true },
    melhor_lance: { type: "numeric" },
    meu_lance: { type: "numeric" },
    posicao: { type: "integer" },
    valor_final_minimo: { type: "numeric" },
    endereco: { type: "text", notNull: true },
    lido_em: { type: "timestamptz", notNull: true, default: pgm.func("now()") },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("lances_na_disputa");
};
