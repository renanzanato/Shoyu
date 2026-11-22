// Reconciliação da coleta com o PNCP (issue #4).
//
// Em coletas:
// - obsoletos: editais que vieram do PNCP numa versão mais velha do que a do
//   banco (página repetida, listagem atrasada, lote fora de ordem). Não
//   sobrescrevem a mais nova.
// - sumidos: editais abertos no banco que não vieram numa coleta completa
//   íntegra (sem erro e sem interrupção). Fica null quando a coleta não foi
//   íntegra: aí o sumiço pode ser só a página que falhou.
// - atraso_total_s e atraso_maximo_s: quanto tempo passou entre o PNCP
//   atualizar o edital (data_atualizacao_global) e a coleta trazer a
//   mudança, somado e o maior, dos editais atualizados.
//
// Em conferencias, sumiu_da_listagem_em: quando uma coleta completa íntegra
// não trouxe o edital. A revalidação consulta esses primeiro. Volta a null
// quando o PNCP manda o edital de novo.
//
// revalidacoes: cada execução da revalidação do estoque, com quantos editais
// mudaram de situação. Tabela à parte de coletas para não virar ponto de
// partida da coleta incremental.
exports.up = (pgm) => {
  pgm.addColumns("coletas", {
    obsoletos: { type: "integer", notNull: true, default: 0 },
    sumidos: { type: "integer" },
    atraso_total_s: { type: "bigint", notNull: true, default: 0 },
    atraso_maximo_s: { type: "integer" },
  });

  pgm.addColumns("conferencias", {
    sumiu_da_listagem_em: { type: "timestamptz" },
  });

  pgm.createTable("revalidacoes", {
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
    candidatos: { type: "integer", notNull: true, default: 0 },
    atualizados: { type: "integer", notNull: true, default: 0 },
    inalterados: { type: "integer", notNull: true, default: 0 },
    obsoletos: { type: "integer", notNull: true, default: 0 },
    ausentes: { type: "integer", notNull: true, default: 0 },
    erros: { type: "integer", notNull: true, default: 0 },
    mudaram_de_situacao: { type: "integer", notNull: true, default: 0 },
    // { mudancas: [{ numeroControlePNCP, de, para }], erros: [...] }
    detalhes: { type: "jsonb", notNull: true, default: "{}" },
    chamadas: { type: "integer", notNull: true, default: 0 },
    recusas_429: { type: "integer", notNull: true, default: 0 },
    tempos_esgotados: { type: "integer", notNull: true, default: 0 },
  });

  pgm.createIndex("revalidacoes", "iniciada_em");
};

exports.down = (pgm) => {
  pgm.dropTable("revalidacoes");
  pgm.dropColumns("conferencias", ["sumiu_da_listagem_em"]);
  pgm.dropColumns("coletas", [
    "obsoletos",
    "sumidos",
    "atraso_total_s",
    "atraso_maximo_s",
  ]);
};
