// Confirmação da fase na plataforma de origem (issue #5).
//
// Em conferencias_na_origem, a tentativa fica separada da confirmação:
// - conferido_em, tentativa_resultado, erro e url_final: a última tentativa
//   ("confirmado" ou o motivo de não ter confirmado: timeout,
//   limite_de_consulta, bloqueado, link_indisponivel, formato_desconhecido,
//   fase_desconhecida, pagina_de_outro_processo...);
// - estado, fase, texto, encerramento, motivo, confirmado_em e valido_ate:
//   a última confirmação. Uma tentativa que falha não a apaga
//   (models/conferencia-na-origem.js); a validade vem de
//   models/confirmacao-na-origem.js.
//
// estado: "aceitando", "nao_aceitando" ou "nao_confirmado" (nunca
// confirmou nada).
exports.up = (pgm) => {
  pgm.addColumns("conferencias_na_origem", {
    estado: {
      type: "text",
      notNull: true,
      default: "nao_confirmado",
      check: "estado IN ('aceitando', 'nao_aceitando', 'nao_confirmado')",
    },
    motivo: { type: "text" },
    confirmado_em: { type: "timestamptz" },
    valido_ate: { type: "timestamptz" },
    tentativa_resultado: { type: "text" },
    url_final: { type: "text" },
  });

  // As conferências de antes: a fase lida vira o estado, com a validade
  // que teria hoje (aberta 3 h, suspensa 3 h, encerrada 7 dias).
  pgm.sql(`
    UPDATE conferencias_na_origem SET
      estado = CASE fase
        WHEN 'aberta' THEN 'aceitando'
        WHEN 'suspensa' THEN 'nao_aceitando'
        WHEN 'encerrada' THEN 'nao_aceitando'
        ELSE 'nao_confirmado'
      END,
      confirmado_em = CASE WHEN fase <> 'desconhecida' THEN conferido_em END,
      valido_ate = CASE fase
        WHEN 'aberta' THEN conferido_em + interval '3 hours'
        WHEN 'suspensa' THEN conferido_em + interval '3 hours'
        WHEN 'encerrada' THEN conferido_em + interval '7 days'
      END,
      tentativa_resultado = CASE
        WHEN fase <> 'desconhecida' THEN 'confirmado'
        WHEN erro IS NOT NULL THEN 'link_indisponivel'
        WHEN texto IS NOT NULL THEN 'fase_desconhecida'
        ELSE 'formato_desconhecido'
      END;
  `);

  pgm.createIndex("conferencias_na_origem", ["estado", "valido_ate"]);
};

exports.down = (pgm) => {
  pgm.dropIndex("conferencias_na_origem", ["estado", "valido_ate"]);
  pgm.dropColumns("conferencias_na_origem", [
    "estado",
    "motivo",
    "confirmado_em",
    "valido_ate",
    "tentativa_resultado",
    "url_final",
  ]);
};
