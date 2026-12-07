// A Assinatura da empresa (ADR 0003: o acompanhamento da disputa, o envio e
// o lance são pagos). O pagamento é no Stripe, por cartão, todo mês; o
// Shoyu só guarda a situação que o Stripe manda pelo webhook.
//
// - assinaturas: uma por empresa. `situacao` é o status da assinatura no
//   Stripe, como veio; `evento_em` é a hora do evento que a gravou, para
//   um evento mais velho, que chegou atrasado, não sobrescrever o mais novo
//   (o Stripe não garante a ordem).
// - eventos_do_stripe: o id de cada evento já tratado. O Stripe manda o
//   mesmo evento de novo quando não recebe 200 a tempo; o segundo não muda
//   nada.
//
// Nenhum dado de cartão passa pelo Shoyu: ele fica no Stripe.
exports.up = (pgm) => {
  pgm.createTable("assinaturas", {
    empresa_id: {
      type: "uuid",
      primaryKey: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    // Quem assinou. A assinatura é da empresa e continua se ele sair.
    usuario_id: {
      type: "uuid",
      references: "usuarios",
      onDelete: "SET NULL",
    },
    cliente_no_stripe: { type: "text" },
    assinatura_no_stripe: { type: "text", unique: true },
    situacao: { type: "text", notNull: true },
    valida_ate: { type: "timestamptz" },
    evento_em: { type: "timestamptz", notNull: true },
    atualizada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.createTable("eventos_do_stripe", {
    id: { type: "text", primaryKey: true },
    tipo: { type: "text", notNull: true },
    recebido_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("eventos_do_stripe");
  pgm.dropTable("assinaturas");
};
