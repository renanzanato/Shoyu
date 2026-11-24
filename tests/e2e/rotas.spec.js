// As rotas da interface antiga saíram do ar (issue #15, ADR 0001): o
// prefixo paralelo /prototipo/* responde 404, na página de 404 do Shoyu.
const { test, expect } = require("./teste.js");

const PROTOTIPO = [
  "/prototipo",
  "/prototipo/entrar",
  "/prototipo/cadastro",
  "/prototipo/app",
];

for (const rota of PROTOTIPO) {
  test(`${rota} responde 404`, async ({ page }) => {
    const resposta = await page.goto(rota);

    expect(resposta.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Não achamos esta página" }),
    ).toBeVisible();
  });
}
