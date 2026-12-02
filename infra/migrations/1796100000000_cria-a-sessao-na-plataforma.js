// A Sessão na plataforma (issue #96, ADR 0003): o perfil do navegador com
// que o Shoyu entra no Compras.gov.br como a empresa.
//
// O perfil (cookies e o "dispositivo confiável" do gov.br) fica no provedor
// do navegador (infra/navegador.js); aqui só o id dele. Enquanto o login está
// no meio (esperando a aprovação no celular, ou o código), há um navegador
// ligado: o id e o endereço dele. O endereço controla um navegador logado,
// então só existe cifrado, como a credencial (infra/cofre.js).
//
// Revogar marca a linha como `revogada`: o perfil e o navegador no provedor
// são apagados logo depois e, se o provedor falhar, na próxima rodada do cron
// (`modo=perfis`). Por isso não há chave estrangeira para usuarios e
// empresas: apagar a pessoa não pode sumir com a linha antes de o perfil
// sair do provedor.
exports.up = (pgm) => {
  pgm.createTable("sessoes_na_plataforma", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    usuario_id: { type: "uuid", notNull: true },
    empresa_id: { type: "uuid", notNull: true },
    perfil_id: { type: "text", notNull: true },
    navegador_id: { type: "text" },
    endereco: { type: "bytea" },
    ligado_em: { type: "timestamptz" },
    estado: {
      type: "text",
      notNull: true,
      check:
        "estado IN ('entrando', 'aguardando_aprovacao', 'aguardando_codigo', 'pronta', 'parou', 'revogada')",
    },
    motivo: { type: "text" },
    ocupada_ate: { type: "timestamptz" },
    pronta_em: { type: "timestamptz" },
    criada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    atualizada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  // Uma só sessão viva por Usuário e empresa; as revogadas esperam o
  // provedor apagar o perfil.
  pgm.createIndex("sessoes_na_plataforma", ["usuario_id", "empresa_id"], {
    name: "sessoes_na_plataforma_viva",
    unique: true,
    where: "estado <> 'revogada'",
  });
};

exports.down = (pgm) => {
  pgm.dropTable("sessoes_na_plataforma");
};
