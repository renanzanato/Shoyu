// Responder ao pregoeiro (issue #85): a mensagem do pregoeiro para a
// empresa vira uma pendência do tipo "resposta". Ela não tem prazo: o campo
// de resposta só abre enquanto o pregoeiro está com a empresa selecionada
// (FAQ do Pregão Eletrônico, fornecedor), e o Shoyu só envia o texto que a
// pessoa aprovou.
exports.up = (pgm) => {
  pgm.dropConstraint("pendencias_na_sessao", "pendencias_na_sessao_tipo_check");
  pgm.addConstraint("pendencias_na_sessao", "pendencias_na_sessao_tipo_check", {
    check: "tipo IN ('convocacao', 'recurso', 'resposta')",
  });
};

exports.down = (pgm) => {
  pgm.sql("DELETE FROM pendencias_na_sessao WHERE tipo = 'resposta';");
  pgm.dropConstraint("pendencias_na_sessao", "pendencias_na_sessao_tipo_check");
  pgm.addConstraint("pendencias_na_sessao", "pendencias_na_sessao_tipo_check", {
    check: "tipo IN ('convocacao', 'recurso')",
  });
};
