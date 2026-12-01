// O resultado pelo PNCP move o Funil e avisa a empresa (issue #68, ADR 0003).
//
// - funil: as etapas Disputa e Habilitação; quem moveu o edital por último
//   (a pessoa ou o Shoyu) e, quando foi o Shoyu, a fonte; e o resultado que
//   o Shoyu achou no PNCP (ganhou ou perdeu), com a fonte. O resultado fica
//   guardado mesmo quando a pessoa já marcou outra etapa: é a divergência.
// - resultados_dos_itens: quem o PNCP diz que ganhou cada item
//   (/itens/{n}/resultados), só dos editais que estão em algum Funil.
// - editais: quando o Shoyu conferiu o resultado e quando ele ficou completo
//   (todos os itens resolvidos), para não consultar de novo.
// - avisos: o que o Shoyu avisa por conta própria (no painel e por e-mail).
//   A chave impede dois avisos do mesmo evento.

const ETAPAS_ANTIGAS =
  "'descartado', 'analisando', 'documentos', 'proposta_enviada', 'resultado'";
const ETAPAS_NOVAS = `${ETAPAS_ANTIGAS}, 'disputa', 'habilitacao'`;

exports.up = (pgm) => {
  pgm.dropConstraint("funil", "funil_etapa_check");
  pgm.addConstraint("funil", "funil_etapa_check", {
    check: `etapa IN (${ETAPAS_NOVAS})`,
  });
  pgm.addColumns("funil", {
    movido_por: {
      type: "text",
      notNull: true,
      default: "pessoa",
      check: "movido_por IN ('pessoa', 'shoyu')",
    },
    // O link que fez o Shoyu mover (só quando movido_por = 'shoyu').
    fonte: { type: "text" },
    resultado: {
      type: "text",
      check: "resultado IN ('ganhou', 'perdeu')",
    },
    resultado_fonte: { type: "text" },
    resultado_em: { type: "timestamptz" },
  });

  pgm.addColumns("editais", {
    resultados_conferidos_em: { type: "timestamptz" },
    resultados_completos_em: { type: "timestamptz" },
  });

  pgm.createTable("resultados_dos_itens", {
    edital_id: {
      type: "uuid",
      notNull: true,
      references: "editais",
      onDelete: "CASCADE",
    },
    numero_item: { type: "integer", notNull: true },
    sequencial_resultado: { type: "integer", notNull: true },
    // CNPJ (ou CPF) do fornecedor, só dígitos e letras.
    ni_fornecedor: { type: "text" },
    nome_fornecedor: { type: "text" },
    quantidade_homologada: { type: "numeric" },
    valor_unitario_homologado: { type: "numeric" },
    valor_total_homologado: { type: "numeric" },
    situacao: {
      type: "text",
      notNull: true,
      check: "situacao IN ('informado', 'cancelado')",
    },
    data_resultado: { type: "date" },
    dados_pncp: { type: "jsonb", notNull: true },
    coletado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("resultados_dos_itens", "resultados_dos_itens_pkey", {
    primaryKey: ["edital_id", "numero_item", "sequencial_resultado"],
  });

  pgm.createTable("avisos", {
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
    empresa_id: {
      type: "uuid",
      notNull: true,
      references: "empresas",
      onDelete: "CASCADE",
    },
    edital_id: {
      type: "uuid",
      references: "editais",
      onDelete: "CASCADE",
    },
    tipo: { type: "text", notNull: true, check: "tipo IN ('resultado')" },
    // O evento: o mesmo evento nunca gera um segundo aviso.
    chave: { type: "text", notNull: true },
    dados: { type: "jsonb", notNull: true },
    criado_em: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
    lido_em: { type: "timestamptz" },
    email_enviado_em: { type: "timestamptz" },
    email_tentativas: { type: "integer", notNull: true, default: 0 },
    email_erro: { type: "text" },
  });
  pgm.addConstraint("avisos", "avisos_usuario_empresa_chave_key", {
    unique: ["usuario_id", "empresa_id", "chave"],
  });
};

exports.down = (pgm) => {
  pgm.dropTable("avisos");
  pgm.dropTable("resultados_dos_itens");
  pgm.dropColumns("editais", [
    "resultados_conferidos_em",
    "resultados_completos_em",
  ]);
  pgm.dropColumns("funil", [
    "movido_por",
    "fonte",
    "resultado",
    "resultado_fonte",
    "resultado_em",
  ]);
  // As etapas novas voltam para a anterior a elas.
  pgm.sql(
    "UPDATE funil SET etapa = 'proposta_enviada' WHERE etapa IN ('disputa', 'habilitacao');",
  );
  pgm.dropConstraint("funil", "funil_etapa_check");
  pgm.addConstraint("funil", "funil_etapa_check", {
    check: `etapa IN (${ETAPAS_ANTIGAS})`,
  });
};
