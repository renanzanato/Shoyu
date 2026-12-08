// A aba Funil do painel (/app#funil), num navegador de verdade, contra as
// rotas e o banco de desenvolvimento: abrir o detalhe de qualquer cartão
// (inclusive de edital fora da página carregada de Oportunidades), avançar,
// voltar, remover do funil e restaurar os Descartados. Só as rotas que
// custam (IA e Infosimples) são respondidas pelo teste.
const { test, expect } = require("./teste.js");
const database = require("../../infra/database.js");
const funilModel = require("../../models/funil.js");
const conta = require("./conta.js");
const dados = require("./dados.js");
const pagina = require("./pagina.js");
const { bloquearGastos } = require("./sem-gasto.js");

const TELEFONE = "+5500000000931";

let preparado;
let usuarioId;

// O "outro" teve o prazo encerrado: sai de Oportunidades, mas continua no
// funil de quem já estava acompanhando.
async function encerrarPrazo(id) {
  await database.query({
    text: `
      UPDATE editais
      SET data_encerramento_proposta = now() - interval '1 day'
      WHERE id = $1;
    `,
    values: [id],
  });
}

test.beforeEach(async ({ page, context }) => {
  await conta.apagarConta(TELEFONE);
  preparado = await dados.preparar({ outros: 1 });
  await encerrarPrazo(preparado.idsDosOutros[0]);
  await bloquearGastos(page);
  usuarioId = await conta.entrar(context, TELEFONE, { cnpj: dados.CNPJ });
});

test.afterAll(async () => {
  await conta.apagarConta(TELEFONE);
  await dados.limpar();
});

function aba(page) {
  return page.locator("#v-funil");
}

function coluna(page, etapa) {
  return aba(page).locator(`.col[data-etapa="${etapa}"]`);
}

// O cartão do kanban pelo id (pelo texto, "OUTRO 1" também acha "OUTRO
// 10"), em qualquer coluna ou na da etapa.
function cartaoNoKanban(page, id) {
  return aba(page).locator(`.kc[data-edital="${id}"]`);
}

function cartaoNaColuna(page, etapa, id) {
  return coluna(page, etapa).locator(`.kc[data-edital="${id}"]`);
}

function detalhe(page) {
  return page.getByRole("dialog", { name: "Detalhe do edital" });
}

// O atalho da barra lateral (o Início e o estado vazio também têm atalhos).
function atalhoNaBarraLateral(page, nome) {
  return page
    .getByRole("navigation", { name: "Painel" })
    .locator(`a[href="#${nome}"]`);
}

function contadorDoFunil(page) {
  return atalhoNaBarraLateral(page, "funil").locator(".n");
}

function oportunidade(page, id) {
  return pagina.cartao(page.locator("#v-oportunidades #list"), id);
}

test("o detalhe de um cartão do funil mostra Elegibilidade, Prontidão, links e as ações do funil", async ({
  page,
}) => {
  await funilModel.mover(usuarioId, preparado.ids.jaLido, "analisando");
  await pagina.abrir(page, "/app#funil");

  await cartaoNaColuna(page, "analisando", preparado.ids.jaLido)
    .getByText("OBJETO E2E JA LIDO", { exact: false })
    .click();

  const drawer = detalhe(page);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText("Prazo aberto no PNCP")).toBeVisible();
  const prontidao = drawer.getByRole("region", { name: "Prontidão" });
  await expect(prontidao).toContainText(
    "Faltam 2 de 3 documentos que o edital pede.",
  );
  await expect(
    prontidao.getByRole("link", { name: /checklist completo de Prontidão/ }),
  ).toHaveAttribute(
    "href",
    `/editais/${preparado.ids.jaLido}?cnpj=${dados.CNPJ}`,
  );
  await expect(
    drawer.getByRole("link", { name: /Edital completo no site do órgão/ }),
  ).toHaveAttribute("target", "_blank");

  // Já está no funil: as ações são as do funil.
  await expect(
    drawer.getByRole("button", { name: "Quero participar" }),
  ).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "avançar →" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "remover" })).toBeVisible();
});

test("o detalhe de um edital fora das Oportunidades carregadas vem da API", async ({
  page,
}) => {
  const [encerrado] = preparado.idsDosOutros;
  await funilModel.mover(usuarioId, encerrado, "proposta_enviada");
  await pagina.abrir(page, "/app#funil");

  await cartaoNaColuna(page, "proposta_enviada", encerrado)
    .getByText("OBJETO E2E OUTRO 1", { exact: false })
    .click();

  const drawer = detalhe(page);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("heading", { level: 1 })).toHaveText(
    "OBJETO E2E OUTRO 1",
  );
  await expect(
    drawer.getByRole("heading", { name: "Elegibilidade" }),
  ).toBeVisible();
  await expect(drawer.getByRole("region", { name: "Prontidão" })).toContainText(
    "Ativa na Receita Federal",
  );
  await expect(
    drawer.getByRole("link", { name: /checklist completo de Prontidão/ }),
  ).toHaveAttribute("href", `/editais/${encerrado}?cnpj=${dados.CNPJ}`);
  await expect(
    drawer.getByRole("link", { name: /Edital completo no site do órgão/ }),
  ).toHaveAttribute("href", /pncp\.gov\.br/);
  await expect(drawer.getByRole("button", { name: "← voltar" })).toBeVisible();
});

test("avançar e voltar entre as etapas, e o que foi gravado fica ao recarregar", async ({
  page,
}) => {
  const id = preparado.ids.jaLido;
  await funilModel.mover(usuarioId, id, "analisando");
  await pagina.abrir(page, "/app#funil");

  const naPrimeira = cartaoNaColuna(page, "analisando", id);
  await expect(
    naPrimeira.getByRole("button", { name: "← voltar" }),
  ).toHaveCount(0);

  for (const etapa of [
    "documentos",
    "proposta_enviada",
    "disputa",
    "habilitacao",
    "resultado",
  ]) {
    await cartaoNoKanban(page, id)
      .getByRole("button", { name: "avançar →" })
      .click();
    await expect(cartaoNaColuna(page, etapa, id)).toBeVisible();
  }
  await expect(
    cartaoNaColuna(page, "resultado", id).getByRole("button", {
      name: "avançar →",
    }),
  ).toHaveCount(0);

  await cartaoNaColuna(page, "resultado", id)
    .getByRole("button", { name: "← voltar" })
    .click();
  await expect(cartaoNaColuna(page, "habilitacao", id)).toBeVisible();
  await expect(cartaoNaColuna(page, "habilitacao", id)).toContainText(
    "Movido por você",
  );

  // Espera a gravação (a tela muda antes da resposta) e recarrega.
  await expect
    .poll(async () => (await funilModel.listar(usuarioId)).itens[0]?.etapa)
    .toBe("habilitacao");
  await pagina.abrir(page, "/app#funil");
  await expect(cartaoNaColuna(page, "habilitacao", id)).toBeVisible();
});

test("se a API falha ao avançar, o cartão volta para a etapa em que estava", async ({
  page,
}) => {
  const id = preparado.ids.jaLido;
  await funilModel.mover(usuarioId, id, "analisando");
  await page.route("**/api/v1/minha-empresa/funil/*", async (rota) => {
    await new Promise((pronto) => setTimeout(pronto, 500));
    return rota.fulfill({ status: 500, json: { erro: "falhou" } });
  });
  await pagina.abrir(page, "/app#funil");

  await cartaoNaColuna(page, "analisando", id)
    .getByRole("button", { name: "avançar →" })
    .click();

  await expect(cartaoNaColuna(page, "documentos", id)).toBeVisible();
  await expect(
    page.getByText("Não deu para salvar. Tente de novo."),
  ).toBeVisible();
  await expect(cartaoNaColuna(page, "analisando", id)).toBeVisible();
});

test("remover do funil atualiza o contador e devolve o edital às Oportunidades", async ({
  page,
}) => {
  const id = preparado.ids.jaLido;
  await funilModel.mover(usuarioId, id, "documentos");
  await pagina.abrir(page, "/app#funil");
  await expect(contadorDoFunil(page)).toHaveText("1");

  await cartaoNaColuna(page, "documentos", id)
    .getByRole("button", { name: "remover" })
    .click();

  await expect(cartaoNoKanban(page, id)).toHaveCount(0);
  await expect(contadorDoFunil(page)).toHaveText("0");

  await atalhoNaBarraLateral(page, "oportunidades").click();
  await expect(oportunidade(page, id)).toBeVisible();

  await expect
    .poll(async () => (await funilModel.listar(usuarioId)).itens.length)
    .toBe(0);
  await pagina.abrir(page, "/app#oportunidades");
  await expect(oportunidade(page, id)).toBeVisible();
});

test("se a API falha ao remover, o cartão volta para a etapa e o contador também", async ({
  page,
}) => {
  const id = preparado.ids.jaLido;
  await funilModel.mover(usuarioId, id, "documentos");
  await page.route("**/api/v1/minha-empresa/funil/*", async (rota) => {
    await new Promise((pronto) => setTimeout(pronto, 500));
    return rota.fulfill({ status: 500, json: { erro: "falhou" } });
  });
  await pagina.abrir(page, "/app#funil");

  await cartaoNaColuna(page, "documentos", id)
    .getByRole("button", { name: "remover" })
    .click();

  await expect(cartaoNoKanban(page, id)).toHaveCount(0);
  await expect(
    page.getByText("Não deu para salvar. Tente de novo."),
  ).toBeVisible();
  await expect(cartaoNaColuna(page, "documentos", id)).toBeVisible();
  await expect(contadorDoFunil(page)).toHaveText("1");
});

test("Restaurar um descartado devolve o edital às Oportunidades, mesmo ao recarregar", async ({
  page,
}) => {
  const id = preparado.ids.jaLido;
  await funilModel.mover(usuarioId, id, "descartado");
  await pagina.abrir(page, "/app#funil");

  const descartados = aba(page).getByRole("region", { name: "Descartados" });
  await expect(descartados).toContainText("1 edital que você não quis");
  await descartados.getByText("Descartados", { exact: true }).click();
  await descartados.getByRole("button", { name: "Restaurar" }).click();

  await expect(descartados).toHaveCount(0);
  await atalhoNaBarraLateral(page, "oportunidades").click();
  await expect(oportunidade(page, id)).toBeVisible();

  await expect
    .poll(async () => (await funilModel.listar(usuarioId)).descartados.length)
    .toBe(0);
  await pagina.abrir(page, "/app#oportunidades");
  await expect(oportunidade(page, id)).toBeVisible();
});
