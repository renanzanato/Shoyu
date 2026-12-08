// O aceite dos Termos de Uso (issue #73): uma linha por Usuário, empresa e
// versão. Sem o aceite da versão publicada, o cofre não guarda a credencial.
// Trocar de empresa não apaga o aceite: ele é o registro de quem autorizou
// o mandato, e volta quando a pessoa escolhe a empresa de novo.
exports.up = (pgm) => {
  pgm.createTable("aceites_dos_termos", {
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
    versao: { type: "text", notNull: true, primaryKey: true },
    aceito_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("aceites_dos_termos");
};
