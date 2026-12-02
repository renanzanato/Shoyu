// O CPF como as pessoas digitam: com ou sem pontuação. Valida pelos dígitos
// verificadores; não consulta a Receita.

function soDigitos(texto) {
  return String(texto ?? "").replace(/\D/g, "");
}

function digitoDoCpf(base) {
  const soma = [...base].reduce(
    (total, digito, indice) =>
      total + Number(digito) * (base.length + 1 - indice),
    0,
  );
  const resto = (soma * 10) % 11;

  return resto === 10 ? 0 : resto;
}

// Recebe só os números.
function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;

  const primeiro = digitoDoCpf(cpf.slice(0, 9));
  const segundo = digitoDoCpf(cpf.slice(0, 10));

  return cpf.endsWith(`${primeiro}${segundo}`);
}

// "52998224725" vira "529.982.247-25", como sai no papel. Outra coisa volta
// como veio.
function formatarCpf(cpf) {
  return String(cpf ?? "").replace(
    /^(\d{3})(\d{3})(\d{3})(\d{2})$/,
    "$1.$2.$3-$4",
  );
}

module.exports = { soDigitos, cpfValido, formatarCpf };
