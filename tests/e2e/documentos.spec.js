// A aba Documentos do painel (/app#documentos), num navegador de verdade:
// a pessoa envia o PDF da certidão com a validade, vê "válida", troca e
// baixa o arquivo sem sair do painel, e conforme os dias passam a situação
// muda sozinha (é calculada a cada vez que a tela abre).
const fs = require("node:fs");
const { test, expect } = require("@playwright/test");
const database = require("../../infra/database.js");
const conta = require("./conta.js");
const { abrir, alertas } = require("./pagina.js");
const { bloquearGastos } = require("./sem-gasto.js");

const CNPJ = "00000000000453";
const TELEFONE = "+5500000000901";

async function limpar() {
  await conta.apagarConta(TELEFONE);
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

// Entra como uma pessoa que já escolheu a empresa e devolve o id dela.
async function entrar(context) {
  await database.query({
    text: "INSERT INTO empresas (cnpj, razao_social) VALUES ($1, 'EMPRESA E2E DOCUMENTOS LTDA');",
    values: [CNPJ],
  });
  return conta.entrar(context, TELEFONE, { cnpj: CNPJ });
}

// Uma data a `dias` de hoje (em Brasília), AAAA-MM-DD.
function daquiA(dias) {
  const hoje = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return new Date(Date.parse(hoje) + dias * 86400000)
    .toISOString()
    .slice(0, 10);
}

// Simula o tempo passando: a validade fica a `dias` de hoje.
async function mudarValidade(usuarioId, dias) {
  await database.query({
    text: "UPDATE documentos_empresa SET validade = $2 WHERE usuario_id = $1 AND tipo = 'certidao_federal';",
    values: [usuarioId, daquiA(dias)],
  });
}

const PDF = Buffer.from("%PDF-1.4\ncertidao federal e2e\n%%EOF\n");
const OUTRO_PDF = Buffer.from("%PDF-1.4\ncertidao federal renovada\n%%EOF\n");

test.beforeEach(async ({ page }) => {
  await limpar();
  // Sem certidão consultada, o painel tentaria a Infosimples (custa).
  await bloquearGastos(page);
});
test.afterAll(limpar);

function aba(page) {
  return page.locator("#v-documentos");
}

function documento(page, tipo) {
  return aba(page).locator(`tbody[data-tipo="${tipo}"]`);
}

// O contador de pendências da aba Documentos, na barra lateral.
function pendencias(page) {
  return page
    .getByRole("navigation", { name: "Painel" })
    .locator('a[href="#documentos"] .n');
}

async function enviarPdf(linha, { nome, buffer, validade }) {
  await linha.getByLabel("Arquivo em PDF, até 5 MB").setInputFiles({
    name: nome,
    mimeType: "application/pdf",
    buffer,
  });
  if (validade) await linha.getByLabel("Válida até").fill(validade);
  await linha.getByRole("button", { name: "Salvar" }).click();
}

test("envia a certidão, vê válida, e no dia certo vira vence em breve e depois vencida", async ({
  page,
  context,
}) => {
  const usuarioId = await entrar(context);
  await abrir(page, "/app#documentos");

  const federal = documento(page, "certidao_federal");
  await expect(federal.getByText("faltando", { exact: true })).toBeVisible();
  await expect(pendencias(page)).toHaveText("9");

  await federal.getByRole("button", { name: "Enviar" }).click();
  await enviarPdf(federal, {
    nome: "cnd-federal.pdf",
    buffer: PDF,
    validade: daquiA(90),
  });

  await expect(federal.getByText("válida", { exact: true })).toBeVisible();
  await expect(federal.getByText("cnd-federal.pdf")).toBeVisible();
  await expect(pendencias(page)).toHaveText("8");
  await expect(page).toHaveURL(/\/app#documentos$/);

  // Faltam 10 dias.
  await mudarValidade(usuarioId, 10);
  await page.reload();
  await expect(
    federal.getByText("vence em breve", { exact: true }),
  ).toBeVisible();
  await expect(
    federal.getByRole("link", { name: "Como obter: Certidão federal" }),
  ).toHaveText("Renovar");

  // Venceu ontem.
  await mudarValidade(usuarioId, -1);
  await page.reload();
  await expect(federal.getByText("vencida", { exact: true })).toBeVisible();
  await expect(pendencias(page)).toHaveText("9");
});

test("troca o PDF guardado e baixa o arquivo novo, sem sair do painel", async ({
  page,
  context,
}) => {
  await entrar(context);
  await abrir(page, "/app#documentos");

  const federal = documento(page, "certidao_federal");
  await federal.getByRole("button", { name: "Enviar" }).click();
  await enviarPdf(federal, {
    nome: "cnd-federal.pdf",
    buffer: PDF,
    validade: daquiA(10),
  });
  await expect(
    federal.getByText("vence em breve", { exact: true }),
  ).toBeVisible();

  // Trocar abre o formulário com a validade de antes.
  await federal.getByRole("button", { name: "Trocar" }).click();
  await expect(federal.getByLabel("Válida até")).toHaveValue(daquiA(10));
  await enviarPdf(federal, {
    nome: "cnd-federal-renovada.pdf",
    buffer: OUTRO_PDF,
    validade: daquiA(120),
  });

  await expect(federal.getByText("válida", { exact: true })).toBeVisible();
  await expect(federal.getByText("cnd-federal-renovada.pdf")).toBeVisible();
  await expect(pendencias(page)).toHaveText("8");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    federal.getByRole("link", { name: "Baixar" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("cnd-federal-renovada.pdf");
  const baixado = await fs.promises.readFile(await download.path());
  expect(baixado.equals(OUTRO_PDF)).toBe(true);
  await expect(page).toHaveURL(/\/app#documentos$/);
});

test("sem arquivo, acima de 5 MB ou sem validade: avisa e não envia", async ({
  page,
  context,
}) => {
  await entrar(context);
  let envios = 0;
  page.on("request", (pedido) => {
    if (pedido.method() === "PUT" && pedido.url().includes("/documentos/")) {
      envios += 1;
    }
  });
  await abrir(page, "/app#documentos");

  const federal = documento(page, "certidao_federal");
  await federal.getByRole("button", { name: "Enviar" }).click();

  await federal.getByRole("button", { name: "Salvar" }).click();
  await expect(alertas(federal)).toHaveText("Escolha o arquivo PDF.");

  await federal.getByLabel("Arquivo em PDF, até 5 MB").setInputFiles({
    name: "grande.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await federal.getByRole("button", { name: "Salvar" }).click();
  await expect(alertas(federal)).toHaveText("O arquivo pode ter até 5 MB.");

  await enviarPdf(federal, { nome: "cnd.pdf", buffer: PDF });
  await expect(alertas(federal)).toHaveText("Informe a validade do documento.");

  expect(envios).toBe(0);
  await expect(federal.getByText("faltando", { exact: true })).toBeVisible();
});

test("não é PDF: a API recusa, o aviso aparece e nada muda", async ({
  page,
  context,
}) => {
  await entrar(context);
  await abrir(page, "/app#documentos");

  const balanco = documento(page, "balanco");
  await balanco.getByRole("button", { name: "Enviar" }).click();
  await enviarPdf(balanco, {
    nome: "balanco.pdf",
    buffer: Buffer.from("isto nao e um pdf"),
  });

  await expect(alertas(balanco)).toHaveText("Envie o documento em PDF.");
  await expect(balanco.getByText("faltando", { exact: true })).toBeVisible();
});

test("Como obter leva ao guia no visual do Shoyu, que volta para o painel", async ({
  page,
  context,
}) => {
  await entrar(context);
  await abrir(page, "/app#documentos");

  await expect(aba(page).locator('a[href="/documentos"]')).toHaveCount(0);
  await documento(page, "contrato_social")
    .getByRole("link", { name: "Como obter: Contrato social" })
    .click();

  await expect(page).toHaveURL(/\/documentos\/como-obter\/contrato_social$/);
  await expect(page.locator('link[href="/css/guia.css"]')).toHaveCount(1);
  await expect(
    page.getByRole("heading", { level: 1, name: /^Como obter:/ }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Voltar para os documentos" }).click();
  await expect(page).toHaveURL(/\/app#documentos$/);
  await expect(documento(page, "contrato_social")).toBeVisible();
});

test("funciona no celular: sem rolagem para o lado, com o formulário aberto", async ({
  page,
  context,
}) => {
  await entrar(context);
  await page.setViewportSize({ width: 360, height: 740 });
  await abrir(page, "/app#documentos");

  const federal = documento(page, "certidao_federal");
  await federal.getByRole("button", { name: "Enviar" }).click();
  await expect(federal.getByLabel("Válida até")).toBeVisible();

  const larguras = await page.evaluate(() => ({
    pagina: document.documentElement.scrollWidth,
    tela: window.innerWidth,
  }));
  expect(larguras.pagina).toBeLessThanOrEqual(larguras.tela);
});

test("o endereço antigo /documentos leva para a aba do painel", async ({
  page,
  context,
}) => {
  await entrar(context);
  await page.goto("/documentos");

  await expect(page).toHaveURL(/\/app#documentos$/);
  await expect(documento(page, "certidao_federal")).toBeVisible();
});

test("quem não entrou vai para o login", async ({ page }) => {
  await page.goto("/documentos");

  await expect(page).toHaveURL(/\/entrar$/);
});
