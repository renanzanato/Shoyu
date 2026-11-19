// Login dos usuários, sem senha: com o Google ou com o WhatsApp.
//
// LGPD: só o necessário, em listas fechadas de colunas conferidas em
// tests/integration/infra/migrations/usuarios-e-sessoes.test.js. Nada de
// foto ou do nome do perfil do WhatsApp. Tokens e segredos ficam só como
// hash: quem ler o banco não consegue entrar como ninguém.
exports.up = (pgm) => {
  pgm.createTable("usuarios", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    // O "sub" do Google: não muda, mesmo se a pessoa trocar o e-mail.
    google_id: { type: "text", unique: true },
    // Só o e-mail que o Google diz ter verificado.
    email: { type: "text" },
    // O nome da conta Google. Quem entra pelo WhatsApp fica sem.
    nome: { type: "text" },
    // Formato internacional (E.164), como o WhatsApp manda: +5511999998888.
    // Alguns números brasileiros antigos vêm sem o 9 na frente.
    telefone: {
      type: "text",
      unique: true,
      check: "telefone ~ '^\\+[1-9][0-9]{7,14}$'",
    },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    atualizado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.addConstraint("usuarios", "usuarios_com_login", {
    check: "google_id IS NOT NULL OR telefone IS NOT NULL",
  });

  pgm.createTable("sessoes", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
    },
    // SHA-256 do token do cookie (o token mesmo fica só no navegador).
    token_hash: { type: "text", notNull: true, unique: true },
    expira_em: { type: "timestamptz", notNull: true },
    criada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.createIndex("sessoes", "usuario_id");
  pgm.createIndex("sessoes", "expira_em");

  // Cada tentativa de entrar pelo WhatsApp: o navegador recebe um código e
  // um segredo (no cookie); a pessoa manda o código para o número do Shoyu
  // e o webhook anota de que telefone veio. Quem tem o segredo entra.
  pgm.createTable("logins_whatsapp", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    codigo: { type: "text", notNull: true, unique: true },
    // SHA-256 do segredo do cookie.
    segredo_hash: { type: "text", notNull: true, unique: true },
    // Preenchido pelo webhook, quando o código chega.
    telefone: { type: "text" },
    confirmado_em: { type: "timestamptz" },
    // Quando o navegador entrou: o login não se repete.
    usado_em: { type: "timestamptz" },
    expira_em: { type: "timestamptz", notNull: true },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.addConstraint("logins_whatsapp", "logins_whatsapp_confirmado_check", {
    check: "(telefone IS NULL) = (confirmado_em IS NULL)",
  });
  pgm.createIndex("logins_whatsapp", "expira_em");
};

exports.down = (pgm) => {
  pgm.dropTable("logins_whatsapp");
  pgm.dropTable("sessoes");
  pgm.dropTable("usuarios");
};
