// Exigências do edital lidas do arquivo principal com IA (models/exigencias.js),
// sob demanda, quando alguém pede na página do edital. Fica guardado para
// não baixar o arquivo e chamar a IA de novo a cada visita.
exports.up = (pgm) => {
  pgm.addColumns("editais", {
    // { situacao, mensagem, arquivo, exigencias, modelo, lidas_em }. O
    // arquivo é o que foi lido: se o arquivo principal mudar, lê de novo.
    exigencias: { type: "jsonb" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("editais", ["exigencias"]);
};
