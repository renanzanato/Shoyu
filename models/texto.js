// Acentos e cedilha depois de separados da letra pelo normalize("NFD"):
// "ç" vira "c" + um desses sinais.
const SINAIS_DE_ACENTO = /[̀-ͯ]/g;

// Deixa o texto pronto para comparar: sem acento, minúsculo e com um espaço
// só entre as palavras (quebras de linha e tabulações também viram espaço).
// "AQUISIÇÃO  DE\r\nINFORMÁTICA" -> "aquisicao de informatica"
function normalizar(texto) {
  if (typeof texto !== "string") return "";

  return texto
    .normalize("NFD")
    .replace(SINAIS_DE_ACENTO, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

exports.normalizar = normalizar;
