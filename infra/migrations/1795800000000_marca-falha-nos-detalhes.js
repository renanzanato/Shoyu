// Quando a busca de itens e arquivos de um edital falhou pela última vez na
// Onda 2 (models/coleta.js, hidratarDetalhesPendentes). O edital continua
// pendente, mas vai para o fim da fila de detalhes (catalogo.filaDeDetalhes):
// sem isso, um edital que o PNCP sempre recusa (404 nos itens) voltava ao
// topo de todo lote e, num lote em que só ele cabia, parava a Onda 2.
// Fica vazio de novo quando os detalhes são coletados ou o edital muda.
exports.up = (pgm) => {
  pgm.addColumn("editais", {
    detalhes_falhou_em: { type: "timestamptz" },
  });
};

exports.down = (pgm) => {
  pgm.dropColumn("editais", "detalhes_falhou_em");
};
