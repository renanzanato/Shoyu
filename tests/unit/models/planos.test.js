const planos = require("../../../models/planos.js");

// Os dois Planos: o gratuito e o de R$ 90 por mês.
const PRECO_DE_90 = {
  active: true,
  currency: "brl",
  unit_amount: 9000,
  recurring: { interval: "month", interval_count: 1 },
};

test("o preço do Plano pago, como o painel mostra", () => {
  expect(planos.precoPorMes()).toBe("R$ 90 por mês");
});

test("em dia é o pago; sem assinatura ou fora do dia, o gratuito", () => {
  expect(planos.planoDa({ liberada: true })).toBe("pago");
  expect(planos.planoDa({ liberada: false })).toBe("gratuito");
  expect(planos.planoDa(null)).toBe("gratuito");
  expect(planos.planoDa(undefined)).toBe("gratuito");
});

test("o preço do Stripe confere só se for R$ 90, em reais, todo mês, ativo", () => {
  expect(planos.precoConfere(PRECO_DE_90)).toBe(true);

  for (const troca of [
    { unit_amount: 9001 },
    { unit_amount: 90 },
    { currency: "usd" },
    { active: false },
    { recurring: null },
    { recurring: { interval: "year", interval_count: 1 } },
    { recurring: { interval: "month", interval_count: 2 } },
  ]) {
    expect(planos.precoConfere({ ...PRECO_DE_90, ...troca })).toBe(false);
  }

  expect(planos.precoConfere(null)).toBe(false);
});
