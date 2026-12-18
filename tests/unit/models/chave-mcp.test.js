const limite = require("infra/limite-de-uso.js");

test("rate limit bloqueia depois do limite na janela", () => {
  const agora = 1000000;
  for (let i = 0; i < 3; i++)
    expect(limite.permitido("teste", 3, 60000, agora)).toBe(true);
  expect(limite.permitido("teste", 3, 60000, agora)).toBe(false);
  expect(limite.permitido("teste", 3, 60000, agora + 61000)).toBe(true);
});
