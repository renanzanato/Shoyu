// Contratos e atas de registro de preço que o PNCP liga a uma compra
// (models/atos-da-compra.js). Com um deles, a disputa já aconteceu
// (models/elegibilidade.js). Só os das compras que o Shoyu tem: o país
// todo passa de 15 mil por dia.
//
// A ligação é pelo número de controle da compra, não pelo id do edital: o
// ato pode chegar antes de o edital ser coletado de novo.
exports.up = (pgm) => {
  pgm.createTable("atos_da_compra", {
    numero_controle_pncp: { type: "text", primaryKey: true },
    numero_controle_pncp_compra: { type: "text", notNull: true },
    tipo: {
      type: "text",
      notNull: true,
      check: "tipo IN ('contrato', 'ata')",
    },
    data_assinatura: { type: "date" },
    fornecedor: { type: "text" },
    cancelado: { type: "boolean", notNull: true, default: false },
    dados_pncp: { type: "jsonb", notNull: true },
    coletado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.createIndex("atos_da_compra", "numero_controle_pncp_compra");

  // Cada rodada dos atualizados (de hora em hora), em lotes: onde parou
  // (tipo_atual, pagina_atual) e, terminada, de onde a próxima parte.
  pgm.createTable("coletas_de_atos", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    iniciada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    finalizada_em: { type: "timestamptz" },
    data_inicial: { type: "date", notNull: true },
    data_final: { type: "date", notNull: true },
    tipo_atual: { type: "text", notNull: true, default: "contratos" },
    pagina_atual: { type: "integer", notNull: true, default: 1 },
    salvos: { type: "integer", notNull: true, default: 0 },
    erro: { type: "text" },
  });

  // Os órgãos cujos contratos e atas antigos já foram carregados: os
  // atualizados só trazem o que mudou daqui para a frente.
  pgm.createTable("cargas_de_atos", {
    orgao_cnpj: { type: "text", primaryKey: true },
    carregado_em: { type: "timestamptz", notNull: true },
    salvos: { type: "integer", notNull: true },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("cargas_de_atos");
  pgm.dropTable("coletas_de_atos");
  pgm.dropTable("atos_da_compra");
};
