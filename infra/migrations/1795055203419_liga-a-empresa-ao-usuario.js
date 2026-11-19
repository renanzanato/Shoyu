// Cada usuário acompanha uma empresa (por enquanto, uma só) e guarda no
// banco o que marcou no checklist ("tenho", validade). Os editais continuam
// de todos; a empresa também, porque os dados dela são públicos. O que é de
// cada um é a escolha e as marcações: duas pessoas da mesma empresa não
// mexem nas marcações uma da outra.
exports.up = (pgm) => {
  pgm.addColumns("usuarios", {
    // Apagar a empresa não apaga a conta: o usuário só fica sem empresa.
    empresa_id: {
      type: "uuid",
      references: "empresas",
      onDelete: "SET NULL",
    },
    // { [documento]: { tem, validade } }, conferido em models/usuario.js.
    // Volta a {} quando o usuário troca de empresa.
    documentos_marcados: {
      type: "jsonb",
      notNull: true,
      default: pgm.func("'{}'::jsonb"),
    },
  });

  pgm.createIndex("usuarios", "empresa_id");
};

exports.down = (pgm) => {
  pgm.dropColumns("usuarios", ["empresa_id", "documentos_marcados"]);
};
