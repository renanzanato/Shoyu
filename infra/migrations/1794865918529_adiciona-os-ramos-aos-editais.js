exports.up = (pgm) => {
  // Ramos do edital (ids de config/ramos.json), calculados por
  // models/ramo.js. Um edital pode ter mais de um. Quando nenhuma
  // palavra-chave bate, fica {nao_classificado}. Vazio (NULL) significa que
  // o edital ainda não passou pela classificação.
  pgm.addColumn("editais", { ramos: { type: "text[]" } });

  // Índice para o filtro "editais do ramo X".
  pgm.createIndex("editais", "ramos", { method: "gin" });
};

exports.down = (pgm) => {
  pgm.dropColumn("editais", "ramos");
};
