import { emailValido, somenteDigitos } from "./campos.js";

const EMAIL_INVALIDO = "Digite um e-mail válido.";

export function validarEntrada({ email, senha }) {
  return {
    mail: emailValido(email) ? "" : EMAIL_INVALIDO,
    pass: senha ? "" : "Digite sua senha.",
  };
}

export function validarCadastro({ nome, email, telefone, cnpj, senha }) {
  return {
    nome: nome.trim() ? "" : "Digite seu nome.",
    mail: emailValido(email) ? "" : EMAIL_INVALIDO,
    cel:
      somenteDigitos(telefone).length >= 10 ? "" : "Digite o WhatsApp com DDD.",
    cnpj: somenteDigitos(cnpj).length === 14 ? "" : "O CNPJ tem 14 números.",
    pass:
      senha.length >= 8 ? "" : "A senha precisa de pelo menos 8 caracteres.",
  };
}

export function forcaDaSenha(senha) {
  const criterios = [
    senha.length >= 8,
    /[A-Za-z]/.test(senha) && /\d/.test(senha),
    senha.length >= 12 || /[^A-Za-z0-9]/.test(senha),
  ];
  return criterios.filter(Boolean).length;
}
