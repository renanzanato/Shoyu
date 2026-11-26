// Compatibilidade pontual para models/coleta.js (janela de Garantia).
// Toda filtragem, hidratação e avaliação do catálogo vive em models/catalogo.js.
const catalogo = require("./catalogo.js");

exports.HORAS_DE_GARANTIA = catalogo.HORAS_DE_GARANTIA;
