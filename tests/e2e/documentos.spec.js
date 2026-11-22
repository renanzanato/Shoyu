// A tela dos documentos da empresa, num navegador de verdade: a pessoa
// envia o PDF da certidão com a validade, vê "Válida", e conforme os dias
// passam a situação muda sozinha (é calculada a cada vez que a tela abre).
const { test, expect } = require("@playwright/test");
const database = require("../../infra/database.js");
const sessao = require("../../models/sessao.js");
const usuario = require("../../models/usuario.js");

const CNPJ = "00000000000453";
const TELEFONE = "+5500000000901";
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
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
  const conta = await usuario.entrarComTelefone(TELEFONE);
  await usuario.escolherEmpresa(conta.id, CNPJ);
  const { token } = await sessao.criar(conta.id);

  await context.addCookies([
    {
      name: sessao.NOME_DO_COOKIE,
      value: token,
      url: BASE_URL,
      httpOnly: true,
    },
  ]);

  return conta.id;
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

test.beforeEach(limpar);
test.afterAll(limpar);

test("envia a certidão, vê Válida, e no dia certo vira Vence em breve e depois Vencida", async ({
  page,
  context,
}) => {
  const usuarioId = await entrar(context);
  await page.goto("/documentos");

  await expect(page.getByText("EMPRESA E2E DOCUMENTOS LTDA")).toBeVisible();
  await expect(
    page.getByText("0 válidos, 0 vencem em breve, 0 vencidos, 9 faltando"),
  ).toBeVisible();

  const federal = page.locator('tr[data-tipo="certidao_federal"]');
  await federal.getByRole("button", { name: "Enviar" }).click();
  await federal.getByLabel("Arquivo em PDF, até 5 MB").setInputFiles({
    name: "cnd-federal.pdf",
    mimeType: "application/pdf",
    buffer: PDF,
  });
  await federal.getByLabel("Válida até").fill(daquiA(90));
  await federal.getByRole("button", { name: "Salvar" }).click();

  await expect(federal.getByText("Válida", { exact: true })).toBeVisible();
  await expect(federal.getByText("cnd-federal.pdf")).toBeVisible();
  await expect(
    page.getByText("1 válido, 0 vencem em breve, 0 vencidos, 8 faltando"),
  ).toBeVisible();

  // Baixar devolve o mesmo arquivo.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    federal.getByRole("link", { name: "Baixar" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("cnd-federal.pdf");

  // Faltam 10 dias.
  await mudarValidade(usuarioId, 10);
  await page.reload();
  await expect(
    federal.getByText("Vence em breve", { exact: true }),
  ).toBeVisible();

  // Venceu ontem.
  await mudarValidade(usuarioId, -1);
  await page.reload();
  await expect(federal.getByText("Vencida", { exact: true })).toBeVisible();
  await expect(federal.getByRole("button", { name: "Trocar" })).toBeVisible();
});

test("não é PDF: avisa e nada muda", async ({ page, context }) => {
  await entrar(context);
  await page.goto("/documentos");

  const balanco = page.locator('tr[data-tipo="balanco"]');
  await balanco.getByRole("button", { name: "Enviar" }).click();
  await balanco.getByLabel("Arquivo em PDF, até 5 MB").setInputFiles({
    name: "balanco.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("isto nao e um pdf"),
  });
  await balanco.getByRole("button", { name: "Salvar" }).click();

  await expect(balanco.getByRole("alert")).toHaveText(
    "Envie o documento em PDF.",
  );
  await expect(balanco.getByText("Faltando", { exact: true })).toBeVisible();
});

test("funciona no celular: sem rolagem para o lado", async ({
  page,
  context,
}) => {
  await entrar(context);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/documentos");

  await expect(page.getByText("9 faltando")).toBeVisible();

  const larguras = await page.evaluate(() => ({
    pagina: document.documentElement.scrollWidth,
    tela: window.innerWidth,
  }));
  expect(larguras.pagina).toBeLessThanOrEqual(larguras.tela);
});

test("quem não entrou vai para o login", async ({ page }) => {
  await page.goto("/documentos");

  await expect(page).toHaveURL(/\/entrar$/);
});
