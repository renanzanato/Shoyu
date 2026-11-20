// Quando o Shoyu conferiu no PNCP, pela última vez, que o edital continua
// como está. A busca só mostra o que foi conferido há pouco (ver
// models/filtro.js): se a coleta parar, o edital some da busca em vez de
// aparecer com dado velho como se fosse garantido.
//
// Tabela à parte, e não uma coluna em editais: a coleta incremental renova
// a conferência de milhares de editais de uma vez, e reescrever as linhas
// largas de editais (dados_pncp, busca) levaria segundos a cada hora.
//
// Os editais que já estão no banco ficam sem conferência até a coleta
// passar por eles: não há como saber quando foram conferidos.
exports.up = (pgm) => {
  pgm.createTable("conferencias", {
    edital_id: {
      type: "uuid",
      primaryKey: true,
      references: "editais",
      onDelete: "CASCADE",
    },
    conferido_em: { type: "timestamptz", notNull: true },
  });

  pgm.createIndex("conferencias", "conferido_em");
};

exports.down = (pgm) => {
  pgm.dropTable("conferencias");
};
