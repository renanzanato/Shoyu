// Sanções da empresa no CEIS e no CNEP (Portal da Transparência), guardadas
// por 24 horas (models/sancoes.js) para não consultar a API a cada página.
// São dados públicos da empresa (CNPJ), não de pessoas.
exports.up = (pgm) => {
  pgm.addColumns("empresas", {
    // Todas as sanções da última consulta, ativas ou não: se ainda vale é
    // conferido na hora de mostrar, com a data do dia.
    sancoes: { type: "jsonb" },
    sancoes_conferidas_em: { type: "timestamptz" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("empresas", ["sancoes", "sancoes_conferidas_em"]);
};
