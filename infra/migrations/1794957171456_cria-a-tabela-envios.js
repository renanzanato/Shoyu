// Quais editais já foram mandados para cada contato, para não mandar de novo.
//
// LGPD: guarda só qual edital foi para qual contato e quando. A mensagem em
// si não é guardada. Apagar o contato apaga os envios dele.
exports.up = (pgm) => {
  pgm.createTable("envios", {
    contato_id: {
      type: "uuid",
      notNull: true,
      references: "contatos",
      onDelete: "CASCADE",
    },
    edital_id: {
      type: "uuid",
      notNull: true,
      references: "editais",
      onDelete: "CASCADE",
    },
    enviado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  // Um edital vai uma vez só para cada contato. O índice desta chave também
  // serve para a busca "editais que este contato ainda não recebeu".
  pgm.addConstraint("envios", "envios_pkey", {
    primaryKey: ["contato_id", "edital_id"],
  });

  // Apagar um edital procura os envios dele.
  pgm.createIndex("envios", "edital_id");
};

exports.down = (pgm) => {
  pgm.dropTable("envios");
};
