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

function escaparParaRegex(palavra) {
  return palavra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Expressão que acha a palavra como palavra inteira em um texto já
// normalizado, aceitando o plural simples ("luva" acha "luvas",
// "hospitalar" acha "hospitalares"), mas não um pedaço de outra palavra
// ("carne" não acha "carneiro").
function expressaoDaPalavra(palavra) {
  const normalizada = escaparParaRegex(normalizar(palavra));

  return new RegExp(`(^|[^a-z0-9])${normalizada}(s|es)?($|[^a-z0-9])`);
}

exports.normalizar = normalizar;
exports.expressaoDaPalavra = expressaoDaPalavra;
