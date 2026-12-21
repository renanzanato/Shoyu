// Banco quente enxuto (issue #164): edital encerrado há mais de 30 dias e
// sem vínculo com usuário sai do banco quente. Ficam duas coisas pequenas:
// o índice mínimo para rebuscar o detalhe no PNCP sob demanda
// (editais_arquivados) e o agregado por mês, UF e modalidade para a
// probabilidade e para o histórico (historico_agregado). O bruto é
// reproduzível da fonte pública pelo numero_controle_pncp.
exports.up = (pgm) => {
  pgm.createTable("editais_arquivados", {
    numero_controle_pncp: { type: "text", primaryKey: true },
    orgao_cnpj: { type: "text" },
    ano_compra: { type: "integer" },
    sequencial_compra: { type: "integer" },
    data_encerramento_proposta: { type: "timestamptz" },
    arquivado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.createTable("historico_agregado", {
    mes: { type: "date", notNull: true },
    uf: { type: "text", notNull: true, default: pgm.func("''") },
    modalidade_id: { type: "integer", notNull: true, default: -1 },
    editais: { type: "bigint", notNull: true, default: 0 },
    itens: { type: "bigint", notNull: true, default: 0 },
    itens_com_resultado: { type: "bigint", notNull: true, default: 0 },
    valor_estimado: { type: "numeric", notNull: true, default: 0 },
    valor_homologado: { type: "numeric", notNull: true, default: 0 },
    atualizado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    primaryKey: ["mes", "uf", "modalidade_id"],
  });
};

exports.down = (pgm) => {
  pgm.dropTable("historico_agregado");
  pgm.dropTable("editais_arquivados");
};
