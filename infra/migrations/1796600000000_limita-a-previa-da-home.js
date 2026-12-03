// Limite da Prévia da Home pública (ADR 0004): quantas consultas cada IP fez
// em cada dia de Brasília. O IP não é guardado, só o hash dele. As linhas de
// dias anteriores são apagadas a cada consulta (models/previa-da-home.js).
exports.up = (pgm) => {
  pgm.createTable("consultas_da_previa", {
    ip_hash: { type: "text", notNull: true },
    dia: { type: "date", notNull: true },
    quantidade: { type: "integer", notNull: true, default: 0 },
  });
  pgm.addConstraint("consultas_da_previa", "consultas_da_previa_pkey", {
    primaryKey: ["ip_hash", "dia"],
  });
};

exports.down = (pgm) => {
  pgm.dropTable("consultas_da_previa");
};
