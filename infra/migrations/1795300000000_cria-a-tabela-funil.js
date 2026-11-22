// O funil de cada usuário: os editais que ele quer disputar, em que etapa
// cada um está, e os que ele dispensou ("não me interessa"), para não
// aparecerem de novo na lista. Vale para a empresa que ele acompanha:
// trocar de empresa mostra outro funil, e voltar para a anterior mostra o
// dela de novo.
//
// Apagar o usuário, a empresa ou o edital apaga as linhas dele.
exports.up = (pgm) => {
  pgm.createTable("funil", {
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
    },
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    edital_id: {
      type: "uuid",
      notNull: true,
      references: "editais",
      onDelete: "CASCADE",
    },
    // As etapas de models/funil.js, ou "descartado".
    etapa: {
      type: "text",
      notNull: true,
      check:
        "etapa IN ('descartado', 'analisando', 'documentos', 'proposta_enviada', 'resultado')",
    },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    atualizado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.addConstraint("funil", "funil_pkey", {
    primaryKey: ["usuario_id", "empresa_id", "edital_id"],
  });
  pgm.createIndex("funil", "edital_id");
};

exports.down = (pgm) => {
  pgm.dropTable("funil");
};
