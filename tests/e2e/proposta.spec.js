// A página de proposta (/editais/<id>/proposta), num navegador de verdade:
// o que se digita fica no rascunho do servidor (issue #57) e volta ao
// reabrir a página; o que o servidor recusa aparece com o motivo.
const { test, expect } = require("./teste.js");
const conta = require("./conta.js");
const dados = require("./dados.js");
const pagina = require("./pagina.js");
const { bloquearGastos } = require("./sem-gasto.js");

const TELEFONE = "+5500000000941";

let preparado;

test.beforeEach(async ({ page, context }) => {
  await conta.apagarConta(TELEFONE);
  preparado = await dados.preparar();
  await bloquearGastos(page);
  await conta.entrar(context, TELEFONE, { cnpj: dados.CNPJ });
});

test.afterAll(async () => {
  await conta.apagarConta(TELEFONE);
  await dados.limpar();
});

test("o preço digitado fica guardado e volta ao reabrir a página", async ({
  page,
}) => {
  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);

  await page.getByLabel("Preço unitário do item 1").fill("12,5");
  await page.getByLabel("Marca / modelo do item 1").fill("Marca E2E");
  await expect(page.getByRole("status")).toHaveText("Rascunho guardado");

  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);
  await expect(page.getByLabel("Preço unitário do item 1")).toHaveValue(
    "R$ 12,50",
  );
  await expect(page.getByLabel("Marca / modelo do item 1")).toHaveValue(
    "Marca E2E",
  );
  await expect(page.getByLabel("Preço unitário do item 2")).toHaveValue("");
});

test("preço recusado pelo servidor aparece com o motivo", async ({ page }) => {
  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);

  await page.getByLabel("Preço unitário do item 2").fill("0");

  await expect(page.getByRole("status")).toHaveText(
    "Confira o preço do item 2: ele precisa ser um valor maior que zero.",
  );
});
