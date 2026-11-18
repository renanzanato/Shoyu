// A coleta não resume mais os editais com IA: o resumo é feito quando
// alguém busca um CNPJ, só para os editais que aparecem na tela
// (models/resumo.js). Os contadores de resumo da coleta deixam de fazer
// sentido. O resumo guardado em editais continua.
exports.up = (pgm) => {
  pgm.dropColumns("coletas", [
    "resumos_gerados",
    "resumos_pulados",
    "resumos_com_erro",
  ]);
};

exports.down = (pgm) => {
  pgm.addColumns("coletas", {
    resumos_gerados: { type: "integer", notNull: true, default: 0 },
    resumos_pulados: { type: "integer", notNull: true, default: 0 },
    resumos_com_erro: { type: "integer", notNull: true, default: 0 },
  });
};
