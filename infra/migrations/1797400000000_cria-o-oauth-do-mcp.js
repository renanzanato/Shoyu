exports.up = (pgm) => {
  pgm.createTable("clientes_oauth_mcp", {
    id: { type: "text", primaryKey: true },
    nome: { type: "text", notNull: true },
    enderecos_de_retorno: { type: "jsonb", notNull: true },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.createTable("codigos_oauth_mcp", {
    hash: { type: "text", primaryKey: true },
    cliente_id: {
      type: "text",
      notNull: true,
      references: "clientes_oauth_mcp",
      onDelete: "CASCADE",
    },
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
    endereco_de_retorno: { type: "text", notNull: true },
    desafio: { type: "text", notNull: true },
    escopo: { type: "text", notNull: true },
    expira_em: { type: "timestamptz", notNull: true },
    usado_em: { type: "timestamptz" },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.createTable("tokens_oauth_mcp", {
    hash: { type: "text", primaryKey: true },
    tipo: { type: "text", notNull: true },
    cliente_id: {
      type: "text",
      notNull: true,
      references: "clientes_oauth_mcp",
      onDelete: "CASCADE",
    },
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
    escopo: { type: "text", notNull: true },
    expira_em: { type: "timestamptz", notNull: true },
    revogado_em: { type: "timestamptz" },
    ultimo_uso_em: { type: "timestamptz" },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("tokens_oauth_mcp", "tokens_oauth_mcp_tipo", {
    check: "tipo IN (\u0027acesso\u0027, \u0027renovacao\u0027)",
  });
};

exports.down = (pgm) => {
  pgm.dropTable("tokens_oauth_mcp");
  pgm.dropTable("codigos_oauth_mcp");
  pgm.dropTable("clientes_oauth_mcp");
};
