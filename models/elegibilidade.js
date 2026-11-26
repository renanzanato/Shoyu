// Interface pública das regras puras de Elegibilidade (compatibilidade com
// models/atos-da-compra.js, ferramentas de amostra e testes de tabela).
// A implementação canônica e o alinhamento com o banco vivem em models/catalogo.js.
const catalogo = require("./catalogo.js");

exports.TEXTOS = catalogo.TEXTOS;
exports.MODALIDADES_COM_DISPUTA = catalogo.MODALIDADES_COM_DISPUTA;
exports.avaliarElegibilidade = catalogo.avaliarElegibilidade;
