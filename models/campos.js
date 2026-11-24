export function somenteDigitos(valor) {
  return valor.replace(/\D/g, "");
}

// Os 14 caracteres do CNPJ, como a API recebe: letras e números nos 12
// primeiros (o CNPJ alfanumérico), só números nos 2 dígitos verificadores.
export function cnpjSemPontuacao(valor) {
  let cnpj = "";

  for (const caractere of String(valor).toUpperCase()) {
    if (cnpj.length === 14) break;

    const aceita = cnpj.length < 12 ? /[A-Z0-9]/ : /\d/;
    if (aceita.test(caractere)) cnpj += caractere;
  }

  return cnpj;
}

// "12.ABC.345/01DE-35": pontua enquanto a pessoa digita, numérico ou
// alfanumérico.
export function formatarCnpj(valor) {
  const cnpj = cnpjSemPontuacao(valor);
  const partes = [
    cnpj.slice(0, 2),
    cnpj.slice(2, 5),
    cnpj.slice(5, 8),
    cnpj.slice(8, 12),
    cnpj.slice(12, 14),
  ];
  const separadores = ["", ".", ".", "/", "-"];

  return partes
    .map((parte, indice) => (parte ? separadores[indice] + parte : ""))
    .join("");
}

export function formatarTelefone(valor) {
  return somenteDigitos(valor)
    .slice(0, 11)
    .replace(/^(\d{2})(\d)/, "($1) $2")
    .replace(/(\d{5})(\d)/, "$1-$2");
}

export function emailValido(valor) {
  return /^\S+@\S+\.\S+$/.test(valor.trim());
}
