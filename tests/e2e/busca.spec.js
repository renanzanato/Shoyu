// A Home pública (/): a consulta por CNPJ no navegador, contra as rotas de
// verdade e o banco de desenvolvimento. Só a Receita Federal (que não conhece
// o CNPJ de teste) é respondida pelo teste, na rota que cadastra a empresa.
const { test, expect } = require("@playwright/test");
const database = require("../../infra/database.js");
const sessao = require("../../models/sessao.js");
const usuario = require("../../models/usuario.js");
const dados = require("./dados.js");
const { bloquearGastos } = require("./sem-gasto.js");

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const TELEFONE = "+5500000000911";
// Os 2 editais de dados.js e mais 2: a Home mostra só 3 dos 4.
const OUTROS = 2;

let preparado;
// O que o navegador pediu às rotas que custam (IA e Infosimples).
let gastos;

// Pregão eletrônico no Compras.gov.br: o escopo em que o Shoyu decide a
// Elegibilidade (models/elegibilidade.js). O edital já lido fica de fora: a
// decisão dele é null, e a Home diz que vale o prazo do PNCP.
async function noEscopoDaElegibilidade() {
  await database.query({
    text: `
      UPDATE editais SET modalidade_id = 6,
        link_sistema_origem = 'https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=e2e'
      WHERE id = ANY($1::uuid[]);
    `,
    values: [[preparado.ids.semLeitura, ...preparado.idsDosOutros]],
  });
}

test.beforeEach(async ({ page }) => {
  preparado = await dados.preparar({ outros: OUTROS });
  await noEscopoDaElegibilidade();
  await bloquearGastos(page);

  gastos = [];
  page.on("request", (pedido) => {
    if (/\/resumos$|\/exigencias$|\/certidoes$/.test(pedido.url())) {
      gastos.push(pedido.url());
    }
  });
});

test.afterEach(async () => {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
});

test.afterAll(async () => {
  await dados.limpar();
});

// A Receita não conhece o CNPJ de teste: a rota que cadastra a empresa
// responde com a empresa já gravada no banco. As oportunidades são as de
// verdade.
async function responderEmpresa(page, { aviso = null } = {}) {
  await page.route("**/api/v1/empresas", (rota) =>
    rota.fulfill({
      status: 201,
      json: { empresa: preparado.empresa, aviso },
    }),
  );
}

// O botão só habilita quando a página hidrata: antes disso, o que se
// digita no campo se perde.
async function abrir(page) {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Ver oportunidades" }),
  ).toBeEnabled();
}

async function buscar(page, cnpj) {
  await abrir(page);
  await page.getByLabel("CNPJ da empresa").fill(cnpj);
  await page.getByRole("button", { name: "Ver oportunidades" }).click();
}

function consultaPorCnpj(page) {
  return page.getByRole("region", { name: "Consulta por CNPJ" });
}

function resultado(page) {
  return page.getByLabel("Resultado da consulta");
}

function alerta(page) {
  return consultaPorCnpj(page).getByRole("alert");
}

test("CNPJ alfanumérico: a empresa, o total real e só 3 Oportunidades", async ({
  page,
}) => {
  await responderEmpresa(page);

  // Digitado em minúsculas e sem pontuação: o campo pontua e aceita letras.
  await abrir(page);
  await page.getByLabel("CNPJ da empresa").pressSequentially("zze2eteste0084");
  await expect(page.getByLabel("CNPJ da empresa")).toHaveValue(
    "ZZ.E2E.TES/TE00-84",
  );
  await page.getByRole("button", { name: "Ver oportunidades" }).click();

  const consulta = resultado(page);

  await expect(consulta).toContainText("EMPRESA E2E LTDA");
  await expect(consulta).toContainText(
    "4 oportunidades abertas para esta empresa, as 3 que mais combinam",
  );

  const oportunidades = consulta.getByRole("listitem");

  await expect(oportunidades).toHaveCount(3);
  // A de prazo mais curto vem primeiro (as notas empatam).
  await expect(oportunidades.first()).toContainText(dados.OBJETOS.semLeitura);
  for (const oportunidade of await oportunidades.all()) {
    await expect(oportunidade).toContainText("ÓRGÃO E2E");
    await expect(oportunidade).toContainText("R$ 1 mil");
    await expect(oportunidade).toContainText(/até \d{2}\/\d{2}/);
    await expect(oportunidade).toContainText(/Encaixe \d+\/100/);
    // Toda Elegibilidade com o motivo e a fonte.
    await expect(oportunidade).toContainText("Fonte:");
    await expect(
      oportunidade.getByRole("link", { name: "PNCP" }),
    ).toHaveAttribute("href", /^https:\/\/pncp\.gov\.br\//);
  }

  // No escopo da Elegibilidade: a decisão do Shoyu.
  await expect(oportunidades.nth(0)).toContainText("Aberto para nova proposta");
  await expect(oportunidades.nth(2)).toContainText("Aberto para nova proposta");
  // Fora do escopo: vale o prazo do PNCP, e a Home diz isso.
  await expect(oportunidades.nth(1)).toContainText(dados.OBJETOS.jaLido);
  await expect(oportunidades.nth(1)).toContainText("Prazo aberto no PNCP");
  await expect(oportunidades.nth(1)).toContainText("vale o que o PNCP publica");

  await expect(
    consulta.getByRole("link", { name: "Criar conta grátis" }),
  ).toHaveAttribute("href", "/cadastro");
  await expect(consulta.getByRole("link", { name: "Entrar" })).toHaveAttribute(
    "href",
    "/entrar",
  );
  await expect(consulta).toContainText("Veja as 4 oportunidades no painel");

  // A prévia não chama a IA nem a Infosimples.
  expect(gastos).toEqual([]);
});

test("CNPJ numérico: o campo pontua e manda o CNPJ digitado à rota", async ({
  page,
}) => {
  const enviados = [];

  await page.route("**/api/v1/empresas", (rota) => {
    enviados.push(rota.request().postDataJSON());
    return rota.fulfill({
      status: 201,
      json: { empresa: preparado.empresa, aviso: null },
    });
  });

  await abrir(page);
  await page.getByLabel("CNPJ da empresa").pressSequentially("26546841000192");
  await expect(page.getByLabel("CNPJ da empresa")).toHaveValue(
    "26.546.841/0001-92",
  );
  await page.getByRole("button", { name: "Ver oportunidades" }).click();

  await expect(resultado(page).getByRole("listitem")).toHaveCount(3);
  expect(enviados).toEqual([{ cnpj: "26.546.841/0001-92" }]);
});

test("empresa que não pode licitar: o aviso da situação cadastral", async ({
  page,
}) => {
  const AVISO =
    "A empresa está BAIXADA na Receita Federal e não pode participar de licitações.";

  await responderEmpresa(page, { aviso: AVISO });
  await buscar(page, dados.CNPJ);

  await expect(resultado(page).getByRole("alert")).toHaveText(AVISO);
});

test("CNPJ inválido: a explicação da rota, sem resultado", async ({ page }) => {
  // Sem simular nada: o servidor recusa antes de ir à Receita.
  await buscar(page, "11.111.111/1111-11");

  await expect(alerta(page)).toContainText("inválido");
  await expect(resultado(page)).toHaveCount(0);
});

test("CNPJ incompleto: pede os 14 caracteres", async ({ page }) => {
  await buscar(page, "12.345");

  await expect(alerta(page)).toHaveText(
    "CNPJ inválido. Confira os 14 caracteres.",
  );
});

test("CNPJ que a Receita não conhece", async ({ page }) => {
  await page.route("**/api/v1/empresas", (rota) =>
    rota.fulfill({ status: 404, json: { erro: "não encontrada" } }),
  );

  await buscar(page, dados.CNPJ);

  await expect(alerta(page)).toHaveText(
    "Não achamos esse CNPJ na Receita Federal.",
  );
});

test("consulta indisponível", async ({ page }) => {
  await page.route("**/api/v1/empresas", (rota) =>
    rota.fulfill({ status: 503, json: { erro: "Receita fora do ar" } }),
  );

  await buscar(page, dados.CNPJ);

  await expect(alerta(page)).toHaveText(
    "A consulta está com problema agora. Tente de novo em alguns minutos.",
  );
});

test("quem já entrou fica na Home, com 'Ir para o painel'", async ({
  page,
  context,
}) => {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  await context.addCookies([
    { name: "shoyu_sessao", value: token, url: BASE_URL, httpOnly: true },
  ]);
  await responderEmpresa(page);

  await buscar(page, dados.CNPJ);

  await expect(page).toHaveURL(`${BASE_URL}/`);

  const cabecalho = page.getByRole("banner");

  await expect(
    cabecalho.getByRole("link", { name: "Ir para o painel" }),
  ).toHaveAttribute("href", "/app");
  await expect(cabecalho.getByRole("link", { name: "Entrar" })).toHaveCount(0);

  // A busca continua funcionando, e o convite leva ao painel.
  await expect(resultado(page).getByRole("listitem")).toHaveCount(3);
  await expect(
    resultado(page).getByRole("link", { name: "Ir para o painel" }),
  ).toHaveAttribute("href", "/app");
});
