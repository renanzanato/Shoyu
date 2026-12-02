// O Shoyu acompanha a sessão pública (issue #70, ADR 0003): logado como a
// empresa, ele lê a fase, o chat do pregoeiro, as convocações e a janela de
// intenção de recurso de cada edital do Funil em que ela participa.
//
// - funil: a fase que o Shoyu viu na sessão (disputa ou habilitacao). O
//   Shoyu move o edital quando a fase muda, uma vez só: se a pessoa tirar o
//   edital de lá, ele fica onde ela pôs, como no Resultado.
// - mensagens_na_sessao: o chat do pregoeiro, uma linha por mensagem (a
//   chave é a da plataforma, ou o conteúdo, para nunca repetir).
// - pendencias_na_sessao: o que tem prazo e só sai com a ordem da pessoa:
//   a convocação (anexar documentos) e a janela de recurso (registrar a
//   intenção). Guarda o que a pessoa aprovou e quando o Shoyu enviou.
//   Responder ao pregoeiro ficou de fora (#85): o manual do fornecedor diz
//   que ele só lê o chat.
// - avisos ganha o tipo sessao_publica (convocação, janela de recurso,
//   inabilitação e prazo vencido).
// - Sem edital, nada disso existe: apagar o edital apaga junto.
exports.up = (pgm) => {
  pgm.addColumns("funil", {
    fase_na_sessao: {
      type: "text",
      check: "fase_na_sessao IN ('disputa', 'habilitacao')",
    },
    fase_na_sessao_em: { type: "timestamptz" },
  });

  const dono = {
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
    },
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    edital_id: {
      type: "uuid",
      notNull: true,
      references: "editais",
      onDelete: "CASCADE",
    },
  };

  pgm.createTable("mensagens_na_sessao", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    ...dono,
    chave: { type: "text", notNull: true },
    autor: { type: "text", notNull: true },
    texto: { type: "text", notNull: true },
    // Como a plataforma mostra a hora (texto), e quando o Shoyu leu.
    enviada_em: { type: "text" },
    para_a_empresa: { type: "boolean", notNull: true, default: false },
    lida_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("mensagens_na_sessao", "mensagens_na_sessao_chave_key", {
    unique: ["usuario_id", "empresa_id", "edital_id", "chave"],
  });

  pgm.createTable("pendencias_na_sessao", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    ...dono,
    tipo: {
      type: "text",
      notNull: true,
      check: "tipo IN ('convocacao', 'recurso')",
    },
    // O evento na plataforma: o mesmo evento nunca vira duas pendências.
    chave: { type: "text", notNull: true },
    prazo: { type: "timestamptz" },
    // O que a plataforma pediu (o assunto e os documentos).
    dados: { type: "jsonb", notNull: true },
    estado: {
      type: "text",
      notNull: true,
      default: "aberta",
      check: "estado IN ('aberta', 'enviando', 'enviada', 'vencida', 'falhou')",
    },
    // O que a pessoa aprovou: os documentos, ou o motivo do recurso.
    aprovado: { type: "jsonb" },
    aprovada_em: { type: "timestamptz" },
    enviada_em: { type: "timestamptz" },
    criada_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("pendencias_na_sessao", "pendencias_na_sessao_chave_key", {
    unique: ["usuario_id", "empresa_id", "chave"],
  });

  pgm.dropConstraint("avisos", "avisos_tipo_check");
  pgm.addConstraint("avisos", "avisos_tipo_check", {
    check: "tipo IN ('resultado', 'sessao', 'sessao_publica')",
  });

  // Quando o Shoyu leu a sessão pública desta empresa pela última vez: a
  // rodada do cron começa pelas que esperam há mais tempo.
  pgm.addColumns("sessoes_na_plataforma", {
    sessao_publica_lida_em: { type: "timestamptz" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns("sessoes_na_plataforma", ["sessao_publica_lida_em"]);
  pgm.sql("DELETE FROM avisos WHERE tipo = 'sessao_publica';");
  pgm.dropConstraint("avisos", "avisos_tipo_check");
  pgm.addConstraint("avisos", "avisos_tipo_check", {
    check: "tipo IN ('resultado', 'sessao')",
  });
  pgm.dropTable("pendencias_na_sessao");
  pgm.dropTable("mensagens_na_sessao");
  pgm.dropColumns("funil", ["fase_na_sessao", "fase_na_sessao_em"]);
};
