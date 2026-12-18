exports.up = (pgm) => {
  pgm.createTable("chaves_mcp", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
    },
    nome: { type: "text", notNull: true },
    prefixo: { type: "text", notNull: true },
    hash: { type: "text", notNull: true, unique: true },
    criada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    revogada_em: { type: "timestamptz" },
    ultimo_uso_em: { type: "timestamptz" },
  });
  pgm.createIndex("chaves_mcp", "empresa_id");
};
exports.down = (pgm) => pgm.dropTable("chaves_mcp");
