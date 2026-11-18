// Cada consulta de certidão feita pela Infosimples (models/certidoes.js):
// a certidão que veio, ou o código do erro. Serve para não pagar de novo
// enquanto a certidão vale, para os limites de consultas e para saber o
// gasto. São dados públicos da empresa (CNPJ), não de pessoas.
exports.up = (pgm) => {
  pgm.createTable("certidoes", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    cnpj: {
      type: "text",
      notNull: true,
      references: "empresas(cnpj)",
      onDelete: "CASCADE",
    },
    // certidao_federal, certidao_fgts ou certidao_trabalhista.
    documento: { type: "text", notNull: true },
    // O código da Infosimples: 200 trouxe a certidão.
    code: { type: "integer", notNull: true },
    regular: { type: "boolean" },
    // negativa, positiva_com_efeito_de_negativa ou positiva.
    tipo: { type: "text" },
    validade: { type: "date" },
    emissao: { type: "date" },
    codigo: { type: "text" },
    // Link do PDF na Infosimples, que some depois de 7 dias.
    comprovante: { type: "text" },
    // O que a Infosimples cobrou, em reais.
    preco: { type: "numeric" },
    consultada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.createIndex("certidoes", ["cnpj", "documento", "consultada_em"]);
  pgm.createIndex("certidoes", "consultada_em");
};

exports.down = (pgm) => {
  pgm.dropTable("certidoes");
};
