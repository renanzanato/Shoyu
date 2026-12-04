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

// A Aprovação (issue #88): o "aprovo" vale para a versão na tela; mudar o
// preço depois pede um novo.
test("aprovar a proposta, reabrir aprovada e mudar o preço pede de novo", async ({
  page,
}) => {
  const aprovacao = page.getByLabel("Aprovação");
  const aprovo = page.getByRole("button", { name: "Aprovo esta proposta" });

  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);
  await expect(aprovacao).toContainText("A proposta ainda não foi aprovada.");

  await page.getByLabel("Preço unitário do item 1").fill("12,5");
  await aprovo.click();
  await expect(aprovacao).toContainText("Proposta aprovada em");
  await expect(aprovo).toBeDisabled();

  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);
  await expect(aprovacao).toContainText("Proposta aprovada em");

  await page.getByLabel("Preço unitário do item 1").fill("13");
  await expect(aprovacao).toContainText(
    "A proposta mudou desde a Aprovação (o preço do item 1). Aprove de novo.",
  );
  await expect(aprovo).toBeEnabled();
});

// O Piso (issue #89): maior que o preço é recusado com o motivo; com Piso,
// o item sai da lista de sem lance automático; na impressão, a coluna some.
test("o Piso por item: recusa acima do preço, avisa quem está sem e não imprime", async ({
  page,
}) => {
  const aprovacao = page.getByLabel("Aprovação");

  await pagina.abrir(page, `/editais/${preparado.ids.jaLido}/proposta`);
  await page.getByLabel("Preço unitário do item 1").fill("10");
  await expect(aprovacao).toContainText(
    "Sem lance automático (sem Piso): item 1.",
  );

  await page.getByLabel("Piso do item 1").fill("11");
  await expect(page.getByRole("status")).toHaveText(
    "O Piso do item 1 é maior que o preço: ele pode ser no máximo o preço.",
  );

  await page.getByLabel("Piso do item 1").fill("9");
  await expect(page.getByRole("status")).toHaveText("Rascunho guardado");
  await expect(aprovacao).not.toContainText("Sem lance automático");

  await page.emulateMedia({ media: "print" });
  await expect(page.getByLabel("Piso do item 1")).toBeHidden();
  await expect(page.getByLabel("Preço unitário do item 1")).toBeVisible();
});
