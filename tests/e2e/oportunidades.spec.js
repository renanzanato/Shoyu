// A aba Oportunidades do painel (/app#oportunidades), num navegador de
// verdade, contra as rotas e o banco de desenvolvimento: Elegibilidade com
// Fonte, motivo e Confirmação na origem; "Fora das novas oportunidades";
// resumos da IA chegando depois da lista; filtros, KPIs, "Ver mais editais"
// e o detalhe rápido com a Prontidão. Só as rotas que custam (IA e
// Infosimples) são respondidas pelo teste.
const { test, expect } = require("@playwright/test");
const database = require("../../infra/database.js");
const sessao = require("../../models/sessao.js");
const usuario = require("../../models/usuario.js");
const dados = require("./dados.js");
const { abrir } = require("./pagina.js");
const { bloquearGastos } = require("./sem-gasto.js");

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const TELEFONE = "+5500000000921";
// Os 2 editais de dados.js e mais 31: passa da página de 30 do painel. Um
// dos 31 é restrito a convocados e fica fora das novas oportunidades.
const OUTROS = 31;
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=e2e";
const RESUMO = "Kit de primeiros socorros para as escolas";

let preparado;

// O edital sem leitura e os outros ficam no escopo das regras de
// Elegibilidade (pregão eletrônico no Compras.gov.br, plataforma sem
// integração); o já lido fica fora (elegibilidade null, sem link de
// origem). O sem leitura fecha em 3 dias (prazo curto) e o primeiro dos
// outros é só para convocados.
async function prepararEditais() {
  const { semLeitura } = preparado.ids;
  const [convocados] = preparado.idsDosOutros;

  await database.query({
    text: `
      UPDATE editais SET modalidade_id = 6, link_sistema_origem = $2
      WHERE id = ANY($1::uuid[]);
    `,
    values: [[semLeitura, ...preparado.idsDosOutros], COMPRAS_GOV],
  });
  await database.query({
    text: `
      UPDATE editais
      SET data_encerramento_proposta = now() + interval '3 days'
      WHERE id = $1;
    `,
    values: [semLeitura],
  });
  await database.query({
    text: `
      UPDATE editais
      SET informacao_complementar = 'Prazo para envio da proposta ajustada pelo licitante convocado.'
      WHERE id = $1;
    `,
    values: [convocados],
  });
}

// Entra como quem já acompanha a empresa de teste.
async function entrar(context) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  await usuario.escolherEmpresa(conta.id, dados.CNPJ);
  const { token } = await sessao.criar(conta.id);

  await context.addCookies([
    {
      name: sessao.NOME_DO_COOKIE,
      value: token,
      url: BASE_URL,
      httpOnly: true,
    },
  ]);
}

// A IA (custa) responde depois de um tempo, só com o resumo do edital já
// lido: a lista aparece antes.
async function responderResumos(page) {
  await page.route("**/api/v1/editais/resumos", async (rota) => {
    const { ids } = rota.request().postDataJSON();
    await new Promise((pronto) => setTimeout(pronto, 500));

    return rota.fulfill({
      json: {
        resumos: ids.includes(preparado.ids.jaLido)
          ? {
              [preparado.ids.jaLido]: {
                o_que_compra: RESUMO,
                quantidade_principal: null,
              },
            }
          : {},
      },
    });
  });
}

async function limparUsuario() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
}

test.beforeEach(async ({ page, context }) => {
  await limparUsuario();
  preparado = await dados.preparar({ outros: OUTROS });
  await prepararEditais();
  await bloquearGastos(page);
  await entrar(context);
});

test.afterAll(async () => {
  await limparUsuario();
  await dados.limpar();
});

function aba(page) {
  return page.locator("#v-oportunidades");
}

function lista(page) {
  return aba(page).locator("#list");
}

function cartao(page, id) {
  return lista(page).locator(`.card[data-edital="${id}"]`);
}

function detalhe(page) {
  return page.getByRole("dialog", { name: "Detalhe do edital" });
}

test("cada cartão mostra a Elegibilidade com motivo, Fonte e Confirmação na origem", async ({
  page,
}) => {
  await abrir(page, "/app#oportunidades");

  // No escopo das regras: aberto, pelo PNCP, numa plataforma sem integração.
  const noEscopo = cartao(page, preparado.idsDosOutros[1]);
  await expect(noEscopo.getByText("Aberto para nova proposta")).toBeVisible();
  await expect(
    noEscopo.getByText(/O PNCP informa que o recebimento de propostas vai até/),
  ).toBeVisible();
  await expect(noEscopo.getByRole("link", { name: "PNCP" })).toHaveAttribute(
    "href",
    /pncp\.gov\.br\/app\/editais\//,
  );
  await expect(noEscopo.getByText("na origem: Sem integração")).toBeVisible();

  // Fora do escopo: vale o prazo do PNCP, e a origem não foi confirmada.
  const foraDoEscopo = cartao(page, preparado.ids.jaLido);
  await expect(foraDoEscopo.getByText("Prazo aberto no PNCP")).toBeVisible();
  await expect(
    foraDoEscopo.getByText(/vale o que o PNCP publica/),
  ).toBeVisible();
  await expect(
    foraDoEscopo.getByText("na origem: Não confirmado"),
  ).toBeVisible();
});

test("os resumos da IA chegam depois da lista e trocam o título do cartão", async ({
  page,
}) => {
  await responderResumos(page);
  await abrir(page, "/app#oportunidades");

  const jaLido = cartao(page, preparado.ids.jaLido);
  await expect(jaLido).toContainText("OBJETO E2E JA LIDO");
  await expect(jaLido.getByText("resumo por IA")).toHaveCount(0);

  await expect(jaLido).toContainText(RESUMO);
  await expect(jaLido.getByText("resumo por IA")).toBeVisible();
});

test("fora das novas oportunidades: recolhido no fim, com situação, motivo e Fonte", async ({
  page,
}) => {
  await abrir(page, "/app#oportunidades");

  const fora = aba(page).getByRole("region", {
    name: "Fora das novas oportunidades",
  });
  await expect(fora).toContainText(
    "1 edital combina, mas não recebe proposta nova agora",
  );
  await expect(cartao(page, preparado.idsDosOutros[0])).toHaveCount(0);

  const item = fora.locator(
    `.card[data-edital="${preparado.idsDosOutros[0]}"]`,
  );
  await expect(item).toBeHidden();
  await fora.getByText("Fora das novas oportunidades").click();

  await expect(item.getByText("Restrito a convocados")).toBeVisible();
  await expect(item.getByText(/não para uma proposta nova/)).toBeVisible();
  await expect(item.getByRole("link", { name: "PNCP" })).toBeVisible();
  await expect(
    item.getByRole("link", { name: "OBJETO E2E OUTRO 1", exact: true }),
  ).toHaveAttribute(
    "href",
    `/editais/${preparado.idsDosOutros[0]}?cnpj=${dados.CNPJ}`,
  );
});

test("KPIs: o total é de todas as oportunidades; o resto, dos editais carregados até ver mais", async ({
  page,
}) => {
  await abrir(page, "/app#oportunidades");

  const kpis = aba(page).locator(".kpis");
  // 2 + 31 editais, menos o restrito a convocados.
  await expect(kpis.locator(".kpi.hl .v")).toHaveText("32");
  await expect(lista(page).locator(".card")).toHaveCount(30);
  await expect(kpis.getByText("entre os 30 editais carregados")).toHaveCount(2);

  await aba(page).getByRole("button", { name: "Ver mais editais" }).click();

  await expect(lista(page).locator(".card")).toHaveCount(32);
  await expect(kpis.getByText(/editais carregados/)).toHaveCount(0);
  await expect(
    aba(page).getByRole("button", { name: "Ver mais editais" }),
  ).toHaveCount(0);
});

test("os chips filtram a lista carregada", async ({ page }) => {
  await abrir(page, "/app#oportunidades");
  // O de prazo curto tem encaixe menor e fica na segunda página.
  await aba(page).getByRole("button", { name: "Ver mais editais" }).click();
  await expect(lista(page).locator(".card")).toHaveCount(32);

  const chips = aba(page).locator(".filters");
  await expect(chips.getByRole("button")).toHaveText([
    "Todos",
    "Combina muito",
    "Prazo curto",
    "Perto de você",
    "Documentos em dia",
  ]);

  await chips.getByRole("button", { name: "Prazo curto" }).click();
  await expect(
    chips.getByRole("button", { name: "Prazo curto" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(lista(page).locator(".card")).toHaveCount(1);
  await expect(cartao(page, preparado.ids.semLeitura)).toContainText(
    "faltam 3 dias",
  );

  // O único com exigências lidas ainda tem 2 documentos faltando.
  await chips.getByRole("button", { name: "Documentos em dia" }).click();
  await expect(lista(page)).toContainText("Nenhum edital neste filtro.");

  await chips.getByRole("button", { name: "Todos" }).click();
  await expect(lista(page).locator(".card")).toHaveCount(32);
});

test("o detalhe rápido mostra a Prontidão, os links e a Elegibilidade completa", async ({
  page,
}) => {
  await abrir(page, "/app#oportunidades");

  await cartao(page, preparado.ids.jaLido)
    .getByRole("button", { name: "OBJETO E2E JA LIDO", exact: false })
    .click();

  const drawer = detalhe(page);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("Você está apta")).toHaveCount(0);

  const prontidao = drawer.getByRole("region", { name: "Prontidão" });
  await expect(prontidao).toContainText("Ativa na Receita Federal");
  await expect(prontidao).toContainText(
    "Faltam 2 de 3 documentos que o edital pede.",
  );
  await expect(prontidao).toContainText("Sanções (CEIS/CNEP)");
  await expect(
    prontidao.getByRole("link", { name: /checklist completo de Prontidão/ }),
  ).toHaveAttribute(
    "href",
    `/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`,
  );

  await expect(drawer.getByText("Prazo aberto no PNCP")).toBeVisible();
  await expect(
    drawer.getByText(/Fase na plataforma de origem não confirmada/),
  ).toBeVisible();
  await expect(
    drawer.getByRole("link", { name: /Edital completo no site do órgão/ }),
  ).toHaveAttribute("target", "_blank");
  await expect(
    drawer.getByRole("button", { name: "Quero participar" }),
  ).toBeVisible();
  await expect(
    drawer.getByRole("button", { name: "Não me interessa" }),
  ).toBeVisible();
});

test("Quero participar some com o cartão na hora e, se a API falha, ele volta", async ({
  page,
}) => {
  await page.route("**/api/v1/minha-empresa/funil/*", async (rota) => {
    await new Promise((pronto) => setTimeout(pronto, 500));
    return rota.fulfill({ status: 500, json: { erro: "falhou" } });
  });
  await abrir(page, "/app#oportunidades");

  const alvo = cartao(page, preparado.ids.jaLido);
  await alvo.getByRole("button", { name: "Quero participar" }).click();

  await expect(alvo).toHaveCount(0);
  await expect(
    page.getByText("Não deu para salvar. Tente de novo."),
  ).toBeVisible();
  await expect(alvo).toHaveCount(1);
});

test("Não me interessa some com o cartão na hora e, se a API falha, ele volta", async ({
  page,
}) => {
  await page.route("**/api/v1/minha-empresa/funil/*", async (rota) => {
    await new Promise((pronto) => setTimeout(pronto, 500));
    return rota.fulfill({ status: 500, json: { erro: "falhou" } });
  });
  await abrir(page, "/app#oportunidades");

  const alvo = cartao(page, preparado.ids.jaLido);
  await alvo.getByRole("button", { name: "Não me interessa" }).click();

  await expect(alvo).toHaveCount(0);
  await expect(
    page.getByText("Não deu para salvar. Tente de novo."),
  ).toBeVisible();
  await expect(alvo).toHaveCount(1);
});

test("Não me interessa tira o edital da lista e ele não volta ao recarregar", async ({
  page,
}) => {
  await abrir(page, "/app#oportunidades");

  const alvo = cartao(page, preparado.ids.jaLido);
  await alvo.getByRole("button", { name: "Não me interessa" }).click();
  await expect(alvo).toHaveCount(0);
  await expect(
    page.getByText("Pronto, não mostramos mais esse edital"),
  ).toBeVisible();

  await abrir(page, "/app#oportunidades");
  await expect(lista(page).locator(".card").first()).toBeVisible();
  await expect(alvo).toHaveCount(0);
});

test("o link antigo #editais abre as Oportunidades", async ({ page }) => {
  await abrir(page, "/app#editais");

  await expect(aba(page)).toHaveClass(/\bon\b/);
  await expect(cartao(page, preparado.ids.jaLido)).toBeVisible();
});
