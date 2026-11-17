// Uma linha para cada execução da coleta de editais (o cron).
exports.up = (pgm) => {
  pgm.createTable("coletas", {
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
    // Ficam vazias enquanto a coleta roda. Se continuarem vazias, a coleta
    // foi cortada no meio (por exemplo, o servidor caiu).
    finalizada_em: { type: "timestamptz" },
    duracao_ms: { type: "integer" },

    // Vazio quando nenhuma página respondeu.
    total_paginas: { type: "integer" },
    paginas_coletadas: { type: "integer", notNull: true, default: 0 },

    novos: { type: "integer", notNull: true, default: 0 },
    atualizados: { type: "integer", notNull: true, default: 0 },
    inalterados: { type: "integer", notNull: true, default: 0 },

    // Páginas que não vieram do PNCP mais editais que não foram salvos.
    erros: { type: "integer", notNull: true, default: 0 },
    detalhes_dos_erros: { type: "jsonb", notNull: true, default: "[]" },

    // A coleta desistiu por muitas páginas seguidas com erro.
    interrompida: { type: "boolean", notNull: true, default: false },
  });
};

exports.down = (pgm) => {
  pgm.dropTable("coletas");
};
