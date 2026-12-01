// O cofre da credencial do Compras.gov.br (issue #69, ADR 0003).
//
// O CPF e a senha só existem aqui, juntos e cifrados (AES-256-GCM, infra/
// cofre.js). A chave fica fora do banco, em COFRE_CHAVE: quem tem só o
// banco não abre nada. O resto da linha não diz nada da credencial: o tipo
// (gov.br do Usuário ou CPF colaborador) e as datas.
//
// A credencial é de quem a entregou, para a empresa que ele acompanha:
// escolher a empresa não prova que a pessoa é dela (como documentos_empresa).
// Apagar é DELETE de verdade: nada fica para trás.
exports.up = (pgm) => {
  pgm.createTable("credenciais", {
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
    tipo: {
      type: "text",
      notNull: true,
      check: "tipo IN ('govbr', 'colaborador')",
    },
    cifrada: { type: "bytea", notNull: true },
    aviso_aceito_em: { type: "timestamptz", notNull: true },
    guardada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("credenciais", "credenciais_pkey", {
    primaryKey: ["usuario_id", "empresa_id"],
  });
};

exports.down = (pgm) => {
  pgm.dropTable("credenciais");
};
