// Os dois Planos do Shoyu: o gratuito e o de R$ 90 por mês, pago pela
// Assinatura no Stripe (models/assinatura.js). Sem infra/: o painel e o
// servidor usam a mesma regra.
//
// O preço cobrado mora no Stripe (STRIPE_PRECO). O Shoyu confere, antes de
// abrir o checkout, que ele é este mesmo valor: o que o painel mostra é o
// que o cartão paga.

const CENTAVOS_POR_MES = 9000;

// "R$ 90 por mês".
function precoPorMes() {
  const reais = (CENTAVOS_POR_MES / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
  });

  return `${reais.replace(/\s/, " ")} por mês`;
}

// O Plano da empresa pela Assinatura: em dia, o pago; senão, o gratuito.
function planoDa(assinatura) {
  return assinatura?.liberada ? "pago" : "gratuito";
}

// O preço do Stripe é o do Plano pago: R$ 90, em reais, todo mês, ativo.
function precoConfere(preco) {
  return (
    preco?.active === true &&
    preco.currency === "brl" &&
    preco.unit_amount === CENTAVOS_POR_MES &&
    preco.recurring?.interval === "month" &&
    preco.recurring?.interval_count === 1
  );
}

exports.precoPorMes = precoPorMes;
exports.planoDa = planoDa;
exports.precoConfere = precoConfere;
