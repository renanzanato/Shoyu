// As Configurações da Empresa (issue #53): o endereço, o representante
// legal (nome e CPF) e os dados bancários que se repetem em toda Proposta.
//
// São de quem guardou, para a empresa que ele acompanha (usuario_id +
// empresa_id), como a credencial: outro Usuário que escolha o mesmo CNPJ
// não vê nem muda. Saem quando ele troca de empresa ou deixa de acompanhar
// (models/empresa-do-usuario.js). Cidade e UF vêm da Receita (tabela
// empresas).
//
// CEP e CPF guardados só com os números. Campo em branco é NULL.
exports.up = (pgm) => {
  pgm.createTable("configuracoes_da_empresa", {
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
    logradouro: { type: "text" },
    numero: { type: "text" },
    complemento: { type: "text" },
    bairro: { type: "text" },
    cep: { type: "text" },
    representante_nome: { type: "text" },
    representante_cpf: { type: "text" },
    banco: { type: "text" },
    agencia: { type: "text" },
    conta: { type: "text" },
    atualizada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("configuracoes_da_empresa");
};
