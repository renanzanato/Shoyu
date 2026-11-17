exports.up = (pgm) => {
  pgm.addColumns("coletas", {
    // "completa" percorre todos os editais abertos; "incremental" busca só o
    // que o PNCP atualizou entre data_inicial e data_final.
    modo: {
      type: "text",
      notNull: true,
      default: "completa",
      check: "modo IN ('completa', 'incremental')",
    },
    data_inicial: { type: "date" },
    data_final: { type: "date" },

    // Coleta incremental: quantos registros o PNCP tem para cada modalidade
    // na janela, contados antes de começar ({ "6": 4694, "8": 4068 }). É o
    // tamanho do trabalho, conhecido de antemão.
    plano: { type: "jsonb" },
    total_registros: { type: "integer" },

    // Registros que vieram do PNCP mas não interessam (sem prazo de proposta
    // aberto e que não estavam no banco).
    ignorados: { type: "integer", notNull: true, default: 0 },

    // Medições das chamadas ao PNCP, contando cada repetição: quantas foram
    // feitas, quantas o PNCP recusou por excesso (429) e quantas passaram do
    // tempo limite.
    chamadas: { type: "integer", notNull: true, default: 0 },
    recusas_429: { type: "integer", notNull: true, default: 0 },
    tempos_esgotados: { type: "integer", notNull: true, default: 0 },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("coletas", [
    "modo",
    "data_inicial",
    "data_final",
    "plano",
    "total_registros",
    "ignorados",
    "chamadas",
    "recusas_429",
    "tempos_esgotados",
  ]);
};
