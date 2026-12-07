// O envio da Proposta (issue #90): o Shoyu cadastra no Compras.gov.br a
// versão aprovada logo depois do "aprovo".
// - envio_estado: NULL (nada enviado), enviando, enviada ou falhou (parou
//   depois do clique em salvar: o Shoyu não repete no escuro).
// - envio_versao: a versão aprovada que foi (ou está indo).
// - enviado_em e envio_comprovante: quando, e o que a plataforma disse.
exports.up = (pgm) => {
  pgm.addColumns("rascunhos_da_proposta", {
    envio_estado: { type: "text" },
    envio_versao: { type: "jsonb" },
    enviado_em: { type: "timestamptz" },
    envio_comprovante: { type: "text" },
  });
  pgm.addConstraint(
    "rascunhos_da_proposta",
    "rascunhos_da_proposta_envio_estado_check",
    "CHECK (envio_estado IN ('enviando', 'enviada', 'falhou'))",
  );
};

exports.down = (pgm) => {
  pgm.dropConstraint(
    "rascunhos_da_proposta",
    "rascunhos_da_proposta_envio_estado_check",
  );
  pgm.dropColumns("rascunhos_da_proposta", [
    "envio_estado",
    "envio_versao",
    "enviado_em",
    "envio_comprovante",
  ]);
};
