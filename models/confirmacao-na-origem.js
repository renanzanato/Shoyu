// Interface pública das regras puras de validade da Confirmação na origem
// (compatibilidade com models/conferencia-na-origem.js e testes de tempo).
// A implementação canônica e o alinhamento com o banco vivem em models/catalogo.js.
const catalogo = require("./catalogo.js");

exports.validoAte = catalogo.validoAte;
exports.estadoNaOrigem = catalogo.estadoNaOrigem;
