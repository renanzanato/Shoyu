// Os documentos que a empresa guarda no Shoyu (certidões, balanço,
// contrato social...), um arquivo por tipo. No MVP o PDF fica dentro do
// próprio Postgres (bytea): custo zero e nenhum serviço a mais. Se crescer,
// migra para um armazenamento de arquivos.
//
// A situação (válida, vence em breve, vencida) não é coluna: é sempre
// calculada na hora (models/situacao-do-documento.js), senão uma certidão
// vencida continuaria "Válida".
//
// Escolher a empresa não prova que a pessoa é dela (qualquer um escolhe
// qualquer CNPJ), e certidões e balanços são sensíveis: por isso cada
// arquivo é de quem enviou, para a empresa que ele acompanha.
exports.up = (pgm) => {
  pgm.createTable("documentos_empresa", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    usuario_id: {
      type: "uuid",
      notNull: true,
      references: "usuarios",
      onDelete: "CASCADE",
    },
    // A chave em models/lista-de-documentos.js (certidao_federal, balanco...).
    tipo: { type: "text", notNull: true },
    // O PDF, até 5 MB (conferido em models/documentos-da-empresa.js).
    arquivo: { type: "bytea", notNull: true },
    nome_arquivo: { type: "text", notNull: true },
    // Só nos tipos que têm validade.
    validade: { type: "date" },
    enviado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  // Enviar de novo substitui o anterior.
  pgm.addConstraint("documentos_empresa", "documentos_empresa_um_por_tipo", {
    unique: ["usuario_id", "empresa_id", "tipo"],
  });
  pgm.createIndex("documentos_empresa", "empresa_id");
};

exports.down = (pgm) => {
  pgm.dropTable("documentos_empresa");
};
