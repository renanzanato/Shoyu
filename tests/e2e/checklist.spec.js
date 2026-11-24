// O checklist da empresa no navegador: a página lê as exigências e consulta
// as certidões sozinha, e a empresa marca o que tem.
const { test, expect } = require("@playwright/test");
const dados = require("./dados.js");
const { bloquearGastos } = require("./sem-gasto.js");

let preparado;

test.beforeEach(async ({ page }) => {
  preparado = await dados.preparar();
  await bloquearGastos(page);
});

test.afterAll(async () => {
  await dados.limpar();
});

// A leitura das exigências chama a IA (custa): responde aqui e conta os
// pedidos.
async function responderExigencias(page) {
  const pedidos = [];

  await page.route("**/api/v1/editais/*/exigencias", (rota) => {
    pedidos.push(rota.request().url());

    return rota.fulfill({ json: dados.LIDAS });
  });

  return pedidos;
}

// A consulta de certidões chama a Infosimples (custa): responde aqui.
async function responderCertidoes(page, certidoes = {}) {
  const pedidos = [];

  await page.route("**/api/v1/empresas/*/certidoes", (rota) => {
    pedidos.push(rota.request().url());

    return rota.fulfill({ json: { certidoes, falhas: {} } });
  });

  return pedidos;
}

function checklist(page) {
  return page.getByRole("region", { name: "Checklist da empresa" });
}

function item(page, nome) {
  return checklist(page).locator("li", { hasText: nome });
}

test("abrindo o checklist, a página lê as exigências sozinha", async ({
  page,
}) => {
  const pedidos = await responderExigencias(page);
  await responderCertidoes(page);

  await page.goto(`/editais/${preparado.ids.semLeitura}?cnpj=${dados.CNPJ}`);

  await expect(checklist(page)).toContainText("Faltam 2 de 3 documentos");
  expect(pedidos).toHaveLength(1);
  await expect(
    page.getByRole("button", { name: "Ler as exigências com IA" }),
  ).toHaveCount(0);
});

test("sem CNPJ, a leitura espera o clique no botão", async ({ page }) => {
  const pedidos = await responderExigencias(page);

  await page.goto(`/editais/${preparado.ids.semLeitura}`);
  await page.waitForLoadState("networkidle");

  expect(pedidos).toHaveLength(0);

  await page.getByRole("button", { name: "Ler as exigências com IA" }).click();

  await expect(
    page.getByRole("region", { name: "O que o edital exige" }),
  ).toContainText("Balanço patrimonial.");
  expect(pedidos).toHaveLength(1);
});

test("marcar 'Tenho' atualiza a conta e fica guardado no navegador", async ({
  page,
}) => {
  await responderCertidoes(page);

  await page.goto(`/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`);
  await expect(checklist(page)).toContainText("Faltam 2 de 3 documentos");

  await item(page, "Balanço patrimonial")
    .getByRole("checkbox", { name: "Tenho" })
    .check();

  await expect(checklist(page)).toContainText("Faltam 1 de 3 documentos");

  // Recarregando, a marcação continua (localStorage).
  await page.reload();
  await expect(checklist(page)).toContainText("Faltam 1 de 3 documentos");
  await expect(
    item(page, "Balanço patrimonial").getByRole("checkbox", { name: "Tenho" }),
  ).toBeChecked();
});

test("certidão com validade antes do prazo da proposta aparece vencida", async ({
  page,
}) => {
  await responderCertidoes(page);

  await page.goto(`/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`);

  const fgts = item(page, "FGTS");

  await fgts.getByRole("checkbox", { name: "Tenho" }).check();
  await fgts.getByLabel("Válido até").fill("2020-01-01");

  await expect(fgts).toContainText("Vencido");
  await expect(checklist(page)).toContainText("Faltam 2 de 3 documentos");
});

test("com o token da Infosimples, consulta as certidões sozinha e mostra a consultada", async ({
  page,
}) => {
  test.skip(
    !process.env.INFOSIMPLES_TOKEN,
    "Sem INFOSIMPLES_TOKEN o servidor não consulta certidões.",
  );

  const pedidos = await responderCertidoes(page, {
    certidao_fgts: {
      documento: "certidao_fgts",
      situacao: "regular",
      tipo: "negativa",
      validade: "2099-12-31",
      emissao: "2026-11-18",
      codigo: "2026111",
      comprovante: "https://www.exemplo.com/comprovante",
      consultada_em: new Date().toISOString(),
    },
  });

  await page.goto(`/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`);

  await expect(item(page, "FGTS")).toContainText("Conferido pelo Shoyu");
  await expect(
    item(page, "FGTS").getByRole("link", { name: "Ver a certidão" }),
  ).toBeVisible();
  await expect(checklist(page)).toContainText("Faltam 1 de 3 documentos");
  expect(pedidos).toHaveLength(1);
});

test("a página do edital está no visual do Shoyu e volta para a busca", async ({
  page,
}) => {
  await responderCertidoes(page);

  await page.goto(`/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`);

  await expect(page.getByRole("link", { name: "Shoyu" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Elegibilidade" }),
  ).toBeVisible();
  await expect(checklist(page)).toContainText("Prontidão");

  await page.getByRole("link", { name: "Voltar para a busca" }).click();
  await expect(page).toHaveURL(/\/$/);
});
