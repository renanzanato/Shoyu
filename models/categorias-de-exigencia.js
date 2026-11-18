// As categorias das exigências do edital (models/exigencias.js), em ordem de
// exibição, com o nome que aparece na página. Fica separado porque a página
// usa no navegador, e models/exigencias.js puxa o banco.
const CATEGORIAS = {
  juridica: "Documentos da empresa",
  fiscal: "Certidões e regularidade fiscal",
  tecnica: "Capacidade técnica",
  economica: "Situação financeira",
  proposta: "Proposta, amostras e declarações",
};

exports.CATEGORIAS = CATEGORIAS;
