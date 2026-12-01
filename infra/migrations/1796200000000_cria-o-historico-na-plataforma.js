// O histórico das ações do Shoyu na plataforma (issue #97, ADR 0003, "Tudo
// fica gravado"): cada passo no Compras.gov.br e no gov.br, com a foto da
// tela. Os campos de senha, CPF e código saem cobertos na foto
// (infra/compras-gov.js).
//
// É de quem entregou a credencial, para a empresa que ele acompanha
// (usuario_id + empresa_id), como a credencial: outro Usuário que escolha o
// mesmo CNPJ não vê. Fica depois que a credencial é apagada (é o registro
// do que o Shoyu fez) e sai quando o Usuário troca de empresa ou deixa de
// acompanhar (models/empresa-do-usuario.js).
//
// sessao_id é a Sessão na plataforma em que a ação aconteceu, sem chave
// estrangeira: a sessão some ao revogar, e o histórico fica.
exports.up = (pgm) => {
  pgm.createTable("acoes_na_plataforma", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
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
    sessao_id: { type: "uuid", notNull: true },
    acao: { type: "text", notNull: true },
    detalhe: { type: "text" },
    endereco: { type: "text" },
    tela: { type: "bytea" },
    feita_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.createIndex("acoes_na_plataforma", [
    "usuario_id",
    "empresa_id",
    { name: "feita_em", sort: "DESC" },
  ]);
};

exports.down = (pgm) => {
  pgm.dropTable("acoes_na_plataforma");
};
