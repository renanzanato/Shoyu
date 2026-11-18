// Empresas que usam a Shoyu e os contatos (telefones) que falam com ela.
//
// LGPD: guardar só o necessário. As duas tabelas têm uma lista fechada de
// colunas, conferida em tests/integration/infra/migrations/
// empresas-e-contatos.test.js:
// - empresas: só os dados públicos que a Shoyu usa (os do converter de
//   models/empresa.js) e o que a empresa quer receber. A resposta inteira da
//   Receita não é guardada: ela traz os sócios, que são pessoas.
// - contatos: o telefone é o único dado pessoal. Nada de nome, foto ou
//   histórico das conversas; só o passo em que a conversa está.

// Ficam na migration, e não importadas de models/, para a migration não
// mudar quando o código mudar.
const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
];

function colunasDeData(pgm) {
  return {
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
  };
}

function listaVazia(pgm) {
  return { type: "text[]", notNull: true, default: pgm.func("'{}'") };
}

exports.up = (pgm) => {
  pgm.createTable("empresas", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },

    // Os 14 caracteres, sem pontuação, como devolve o validarCnpj. Os 12
    // primeiros podem ter letras (CNPJ alfanumérico).
    cnpj: {
      type: "text",
      notNull: true,
      unique: true,
      check: "cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'",
    },

    // Dados públicos da Receita, como saem do converter de models/empresa.js.
    // A razão social do MEI é o nome da pessoa: a fonte já mascara o CPF.
    razao_social: { type: "text" },
    nome_fantasia: { type: "text" },
    cnae_principal_codigo: { type: "text" },
    cnae_principal_descricao: { type: "text" },
    // [{ codigo, descricao }]
    cnaes_secundarios: {
      type: "jsonb",
      notNull: true,
      default: pgm.func("'[]'::jsonb"),
    },
    uf_sigla: { type: "text" },
    municipio_nome: { type: "text" },
    codigo_ibge: { type: "text" },
    // 1 nula, 2 ativa, 3 suspensa, 4 inapta, 8 baixada.
    situacao_cadastral_id: { type: "integer" },
    situacao_cadastral_nome: { type: "text" },
    // 1 micro empresa, 3 pequeno porte, 5 demais.
    porte_id: { type: "integer" },
    porte_nome: { type: "text" },
    // Só a empresa ATIVA pode licitar.
    pode_licitar: { type: "boolean", notNull: true, default: false },
    // Quando os dados públicos foram consultados, para saber se estão velhos.
    dados_publicos_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },

    // Ids de config/ramos.json: os que vieram dos CNAEs (models/ramo.js) ou
    // os que o usuário disse que vende.
    ramos: listaVazia(pgm),
    ufs_de_interesse: {
      ...listaVazia(pgm),
      check: `ufs_de_interesse <@ ARRAY[${UFS.map((uf) => `'${uf}'`).join(", ")}]::text[]`,
    },
    // Palavras que a própria empresa escolheu, além das dos ramos.
    palavras_chave: listaVazia(pgm),

    ...colunasDeData(pgm),
  });

  pgm.createTable("contatos", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },

    // Formato internacional (E.164): +5511999998888. Um telefone fala por
    // uma empresa só.
    telefone: {
      type: "text",
      notNull: true,
      unique: true,
      check: "telefone ~ '^\\+[1-9][0-9]{7,14}$'",
    },

    // Vazio enquanto o contato ainda não disse o CNPJ. Apagar a empresa não
    // apaga o contato: ele continua tendo consentido (ou saído).
    empresa_id: {
      type: "uuid",
      references: "empresas",
      onDelete: "SET NULL",
    },

    // O contato só é criado depois que a pessoa aceita receber mensagens.
    consentimento_em: { type: "timestamptz", notNull: true },

    // "saiu": pediu para parar. O telefone fica guardado para a Shoyu não
    // mandar mais nada, e saiu_em registra quando foi.
    status: {
      type: "text",
      notNull: true,
      default: "ativo",
      check: "status IN ('ativo', 'saiu')",
    },
    saiu_em: { type: "timestamptz" },

    // Em que passo a conversa está (o que a Shoyu espera ouvir agora). Não
    // é histórico: as mensagens em si não são guardadas.
    estado_conversa: {
      type: "text",
      notNull: true,
      default: "aguardando_cnpj",
    },

    ...colunasDeData(pgm),
  });

  pgm.addConstraint("contatos", "contatos_saiu_em_check", {
    check: "(status = 'saiu') = (saiu_em IS NOT NULL)",
  });

  // Busca os contatos de uma empresa.
  pgm.createIndex("contatos", "empresa_id");
};

exports.down = (pgm) => {
  pgm.dropTable("contatos");
  pgm.dropTable("empresas");
};
