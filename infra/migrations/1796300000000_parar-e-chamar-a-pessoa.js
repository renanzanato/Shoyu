// Parar e chamar a pessoa (issue #98, ADR 0003): quando a tela foge do
// esperado, a Sessão na plataforma para e o Shoyu avisa.
//
// - sessoes_na_plataforma ganha o estado aguardando_pessoa: o gov.br mostrou
//   o desafio anti-robô, o navegador fica ligado e a pessoa resolve pela
//   tela ao vivo no painel.
// - avisos ganha o tipo sessao: a sessão parou ou precisa da pessoa. Sem
//   edital: edital_id fica vazio.
exports.up = (pgm) => {
  pgm.dropConstraint(
    "sessoes_na_plataforma",
    "sessoes_na_plataforma_estado_check",
  );
  pgm.addConstraint(
    "sessoes_na_plataforma",
    "sessoes_na_plataforma_estado_check",
    {
      check:
        "estado IN ('entrando', 'aguardando_aprovacao', 'aguardando_codigo', 'aguardando_pessoa', 'pronta', 'parou', 'revogada')",
    },
  );
  pgm.dropConstraint("avisos", "avisos_tipo_check");
  pgm.addConstraint("avisos", "avisos_tipo_check", {
    check: "tipo IN ('resultado', 'sessao')",
  });
};

exports.down = (pgm) => {
  pgm.sql("DELETE FROM avisos WHERE tipo = 'sessao';");
  pgm.dropConstraint("avisos", "avisos_tipo_check");
  pgm.addConstraint("avisos", "avisos_tipo_check", {
    check: "tipo IN ('resultado')",
  });
  pgm.sql(
    "UPDATE sessoes_na_plataforma SET estado = 'parou', motivo = 'captcha', navegador_id = NULL, endereco = NULL WHERE estado = 'aguardando_pessoa';",
  );
  pgm.dropConstraint(
    "sessoes_na_plataforma",
    "sessoes_na_plataforma_estado_check",
  );
  pgm.addConstraint(
    "sessoes_na_plataforma",
    "sessoes_na_plataforma_estado_check",
    {
      check:
        "estado IN ('entrando', 'aguardando_aprovacao', 'aguardando_codigo', 'pronta', 'parou', 'revogada')",
    },
  );
};
