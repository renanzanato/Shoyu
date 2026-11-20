// A última vez que o Shoyu abriu a página do edital na plataforma de
// origem e a fase que encontrou (models/conferencia-na-origem.js). A busca
// usa a conferência recente: o PNCP atrasa, a plataforma é onde a proposta
// é enviada.
//
// fase: "aberta", "suspensa", "encerrada" ou "desconhecida" (não deu para
// ler; o erro ou o texto novo fica guardado). encerramento: o fim do
// recebimento de propostas que a plataforma mostra.
exports.up = (pgm) => {
  pgm.createTable("conferencias_na_origem", {
    edital_id: {
      type: "uuid",
      primaryKey: true,
      references: "editais",
      onDelete: "CASCADE",
    },
    conferido_em: { type: "timestamptz", notNull: true },
    plataforma: { type: "text", notNull: true },
    url: { type: "text", notNull: true },
    fase: {
      type: "text",
      notNull: true,
      check: "fase IN ('aberta', 'suspensa', 'encerrada', 'desconhecida')",
    },
    texto: { type: "text" },
    encerramento: { type: "timestamptz" },
    erro: { type: "text" },
  });

  pgm.createIndex("conferencias_na_origem", "conferido_em");
};

exports.down = (pgm) => {
  pgm.dropTable("conferencias_na_origem");
};
