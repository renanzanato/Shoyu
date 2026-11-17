// Itens e arquivos de cada edital, vindos do PNCP. Os nomes das colunas
// seguem os campos do PNCP em snake_case, como na tabela editais.
// Campos e medições em docs/pncp-itens-e-arquivos.md.

// Apagar o edital apaga junto o que é dele.
const EDITAL = {
  type: "uuid",
  notNull: true,
  references: "editais",
  onDelete: "CASCADE",
};

function colunasDeControle(pgm) {
  return {
    // Registro exatamente como o PNCP mandou.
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
  };
}

exports.up = (pgm) => {
  pgm.createTable("itens", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    edital_id: EDITAL,

    // Identifica o item dentro do edital. Nem sempre é 1, 2, 3.
    numero_item: { type: "integer", notNull: true },
    descricao: { type: "text" },
    quantidade: { type: "numeric" },
    valor_unitario_estimado: { type: "numeric" },
    valor_total: { type: "numeric" },
    // Texto livre no PNCP: "KG", "KILOG", "Unidade", "UN"...
    unidade_medida: { type: "text" },
    // "M" (material) ou "S" (serviço).
    material_ou_servico: {
      type: "text",
      check: "material_ou_servico IN ('M', 'S')",
    },

    // Quando é true, o PNCP manda os valores zerados.
    orcamento_sigiloso: { type: "boolean" },
    // 1 = exclusivo para ME/EPP, 3 = cota reservada, 4 = sem benefício,
    // 5 = não se aplica.
    tipo_beneficio: { type: "integer" },
    tipo_beneficio_nome: { type: "text" },
    // Preenchidos em menos de 10% dos itens.
    catalogo_codigo_item: { type: "text" },
    ncm_nbs_codigo: { type: "text" },

    ...colunasDeControle(pgm),
  });

  // Não deixa o mesmo item entrar duas vezes no edital. O índice desta regra
  // também serve para buscar os itens de um edital.
  pgm.addConstraint("itens", "itens_edital_id_numero_item_key", {
    unique: ["edital_id", "numero_item"],
  });

  pgm.createTable("arquivos", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    edital_id: EDITAL,

    // Identifica o arquivo dentro do edital.
    sequencial_documento: { type: "integer", notNull: true },
    // Costuma ser o nome do arquivo, mas é texto livre.
    titulo: { type: "text" },
    // Tipo do documento ("Edital", "Termo de Referência"...), não o formato.
    tipo_documento_id: { type: "integer" },
    tipo_documento_nome: { type: "text" },
    // Link para baixar. O arquivo em si não é guardado.
    url: { type: "text" },
    data_publicacao_pncp: { type: "timestamptz" },

    ...colunasDeControle(pgm),
  });

  pgm.addConstraint("arquivos", "arquivos_edital_id_sequencial_documento_key", {
    unique: ["edital_id", "sequencial_documento"],
  });
};

exports.down = (pgm) => {
  pgm.dropTable("arquivos");
  pgm.dropTable("itens");
};
