// O rascunho da Proposta (issue #57): um por Usuário e edital, com os
// itens cotados (preço unitário e marca) e os dados da empresa que saem no
// papel, como a pessoa deixou na página de proposta.
//
// É de quem montou, para a empresa que ele acompanha (usuario_id +
// empresa_id), como as Configurações da Empresa: leva o CPF do
// representante e a conta, então sai quando ele troca de empresa ou deixa
// de acompanhar (models/empresa-do-usuario.js). Sai também com o edital.
//
// itens: [{ numero_item, preco, marca }], preço em reais (número).
// Os dados são o texto da página; campo em branco é NULL.
exports.up = (pgm) => {
  pgm.createTable("rascunhos_da_proposta", {
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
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
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    itens: { type: "jsonb", notNull: true, default: "[]" },
    endereco: { type: "text" },
    email: { type: "text" },
    telefone: { type: "text" },
    representante_nome: { type: "text" },
    representante_cpf: { type: "text" },
    dados_bancarios: { type: "text" },
    atualizado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("rascunhos_da_proposta");
};
