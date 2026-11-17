// Uma coluna para cada campo de models/edital.js (converter), com o nome em
// snake_case: numeroControlePNCP -> numero_controle_pncp.
exports.up = (pgm) => {
  pgm.createTable("editais", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },

    // Identificador do edital no PNCP: é por ele que sabemos se já temos o
    // edital salvo.
    numero_controle_pncp: { type: "text", notNull: true, unique: true },
    numero_compra: { type: "text" },
    ano_compra: { type: "integer" },
    sequencial_compra: { type: "integer" },
    processo: { type: "text" },
    objeto_compra: { type: "text" },
    informacao_complementar: { type: "text" },
    srp: { type: "boolean" },

    // numeric não perde centavos, ao contrário de float.
    valor_total_estimado: { type: "numeric" },
    valor_total_homologado: { type: "numeric" },

    modalidade_id: { type: "integer" },
    modalidade_nome: { type: "text" },
    modo_disputa_id: { type: "integer" },
    modo_disputa_nome: { type: "text" },
    tipo_instrumento_convocatorio_codigo: { type: "integer" },
    tipo_instrumento_convocatorio_nome: { type: "text" },
    situacao_compra_id: { type: "integer" },
    situacao_compra_nome: { type: "text" },

    data_abertura_proposta: { type: "timestamptz" },
    data_encerramento_proposta: { type: "timestamptz" },
    data_publicacao_pncp: { type: "timestamptz" },
    data_inclusao: { type: "timestamptz" },
    data_atualizacao: { type: "timestamptz" },
    data_atualizacao_global: { type: "timestamptz" },

    link_sistema_origem: { type: "text" },
    link_processo_eletronico: { type: "text" },
    justificativa_presencial: { type: "text" },
    // Só vimos null vindo do PNCP: jsonb aceita qualquer formato que vier.
    emenda_parlamentar: { type: "jsonb" },
    usuario_nome: { type: "text" },

    orgao_cnpj: { type: "text" },
    orgao_razao_social: { type: "text" },
    orgao_poder_id: { type: "text" },
    orgao_esfera_id: { type: "text" },

    unidade_codigo: { type: "text" },
    unidade_nome: { type: "text" },
    unidade_uf_sigla: { type: "text" },
    unidade_uf_nome: { type: "text" },
    unidade_municipio_nome: { type: "text" },
    unidade_codigo_ibge: { type: "text" },

    orgao_sub_rogado_cnpj: { type: "text" },
    orgao_sub_rogado_razao_social: { type: "text" },
    orgao_sub_rogado_poder_id: { type: "text" },
    orgao_sub_rogado_esfera_id: { type: "text" },

    unidade_sub_rogada_codigo: { type: "text" },
    unidade_sub_rogada_nome: { type: "text" },
    unidade_sub_rogada_uf_sigla: { type: "text" },
    unidade_sub_rogada_uf_nome: { type: "text" },
    unidade_sub_rogada_municipio_nome: { type: "text" },
    unidade_sub_rogada_codigo_ibge: { type: "text" },

    amparo_legal_codigo: { type: "integer" },
    amparo_legal_nome: { type: "text" },
    amparo_legal_descricao: { type: "text" },

    fontes_orcamentarias: { type: "jsonb", notNull: true, default: "[]" },

    // Item do PNCP exatamente como chegou, para reprocessar se o converter
    // mudar.
    dados_pncp: { type: "jsonb", notNull: true },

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

  // As buscas filtram por prazo (editais abertos) e por UF.
  pgm.createIndex("editais", "data_encerramento_proposta");
  pgm.createIndex("editais", "unidade_uf_sigla");
};

exports.down = (pgm) => {
  pgm.dropTable("editais");
};
