// Qualidade do feed medida a cada execução da coleta (issue #6).
//
// Em coletas, qualidade: os indicadores de models/monitoramento.js
// (indicadoresDeQualidade) no momento em que a coleta terminou: atraso da
// última coleta íntegra, falhas, editais fora do feed por motivo,
// divergências PNCP × origem e cobertura da verificação por plataforma.
// Fica null enquanto a coleta roda, ou se a medição falhar. Os alertas de
// tendência (divergências em alta) comparam com as execuções anteriores.
exports.up = (pgm) => {
  pgm.addColumns("coletas", {
    qualidade: { type: "jsonb" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("coletas", ["qualidade"]);
};
