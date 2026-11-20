// A busca por CNPJ no navegador: a lista aparece, a IA resume os editais da
// tela e o card dos editais já lidos diz quantos documentos faltam.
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

const RESUMO = {
  o_que_compra: "Luvas de procedimento para a rede municipal de saúde.",
  quantidade_principal: "1000 caixas de luva M",
  valor: 1000,
  prazo: null,
  onde: "Campinas/SP",
};

// A Receita não conhece o CNPJ de teste: a rota que cadastra a empresa
// responde com a empresa já gravada no banco. A lista de oportunidades é a
// de verdade.
async function responderEmpresa(page) {
  await page.route("**/api/v1/empresas", (rota) =>
    rota.fulfill({
      status: 201,
      json: { empresa: preparado.empresa, aviso: null },
    }),
  );
}

// A rota de resumos chama a IA (custa): responde aqui, depois de `espera`
// ms, e guarda os ids pedidos.
async function responderResumos(page, { espera = 0 } = {}) {
  const pedidos = [];

  await page.route("**/api/v1/editais/resumos", async (rota) => {
    const { ids } = rota.request().postDataJSON();

    pedidos.push(ids);
    await new Promise((resolver) => setTimeout(resolver, espera));
    await rota.fulfill({
      json: {
        resumos: Object.fromEntries(
          ids.map((id) => [
            id,
            id === preparado.ids.semLeitura ? RESUMO : null,
          ]),
        ),
      },
    });
  });

  return pedidos;
}

async function buscar(page) {
  await page.goto("/");
  await page.fill("#cnpj", dados.CNPJ);
  await page.getByRole("button", { name: "Ver oportunidades" }).click();
}

function card(page, objetoOuResumo) {
  return page.locator("li.card", { hasText: objetoOuResumo });
}

test("a lista aparece antes do resumo, e o resumo da IA entra no card", async ({
  page,
}) => {
  await responderEmpresa(page);
  const pedidos = await responderResumos(page, { espera: 1500 });

  await buscar(page);

  // Primeiro o objeto original, com o aviso de que a IA está resumindo.
  const doEdital = card(page, dados.OBJETOS.semLeitura);

  await expect(doEdital).toBeVisible();
  await expect(doEdital).toContainText("Resumindo com IA...");

  // Depois o resumo, com o selo.
  const resumido = card(page, RESUMO.o_que_compra);

  await expect(resumido).toBeVisible();
  await expect(resumido).toContainText("Resumo gerado por IA");
  await expect(page.getByText("Resumindo com IA...")).toHaveCount(0);

  // A IA só foi chamada para os editais da tela.
  expect(pedidos.flat()).toEqual(
    expect.arrayContaining([preparado.ids.semLeitura]),
  );
});

test("sem resposta da IA, o card fica com o objeto original", async ({
  page,
}) => {
  await responderEmpresa(page);
  await page.route("**/api/v1/editais/resumos", (rota) =>
    rota.fulfill({ status: 500, json: { erro: "fora do ar" } }),
  );

  await buscar(page);

  const doEdital = card(page, dados.OBJETOS.semLeitura);

  await expect(doEdital).toBeVisible();
  await expect(page.getByText("Resumindo com IA...")).toHaveCount(0);
  await expect(doEdital).not.toContainText("Resumo gerado por IA");
});

test("o card do edital já lido diz quantos documentos faltam", async ({
  page,
}) => {
  await responderEmpresa(page);
  await responderResumos(page);

  await buscar(page);

  // CNPJ o Shoyu confere; faltam FGTS e balanço.
  await expect(card(page, dados.OBJETOS.jaLido)).toContainText(
    "Faltam 2 de 3 documentos",
  );
  // O edital ainda não lido não mostra a conta.
  await expect(card(page, RESUMO.o_que_compra)).not.toContainText("Faltam");
});

test("a conta do card usa as marcações guardadas no navegador", async ({
  page,
}) => {
  await page.addInitScript((cnpj) => {
    localStorage.setItem(
      `shoyu:documentos:${cnpj}`,
      JSON.stringify({ balanco: { tem: true, validade: null } }),
    );
  }, dados.CNPJ);
  await responderEmpresa(page);
  await responderResumos(page);

  await buscar(page);

  await expect(card(page, dados.OBJETOS.jaLido)).toContainText(
    "Faltam 1 de 3 documentos",
  );
});

test("'Ver o que falta' leva ao checklist da empresa no edital", async ({
  page,
}) => {
  await responderEmpresa(page);
  await responderResumos(page);

  await buscar(page);
  await card(page, dados.OBJETOS.jaLido)
    .getByRole("link", { name: "Ver o que falta" })
    .click();

  await expect(page).toHaveURL(
    new RegExp(`/editais/${preparado.ids.jaLido}\\?cnpj=${dados.CNPJ}`),
  );
  await expect(page.getByText("Checklist da EMPRESA E2E LTDA")).toBeVisible();
});

test("com o token da Infosimples, consulta as certidões ao achar a empresa, sem abrir edital", async ({
  page,
}) => {
  test.skip(
    !process.env.INFOSIMPLES_TOKEN,
    "Sem INFOSIMPLES_TOKEN o servidor não consulta certidões.",
  );

  await responderEmpresa(page);
  await responderResumos(page);

  // A consulta leva até 2 minutos: aqui ela só responde quando o teste
  // mandar, para ver os editais aparecerem antes dela.
  const pedidos = [];
  let responder;
  const respondida = new Promise((resolver) => (responder = resolver));

  await page.route("**/api/v1/empresas/*/certidoes", async (rota) => {
    pedidos.push(rota.request().method());
    await respondida;
    await rota.fulfill({
      json: {
        certidoes: {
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
        },
        falhas: { certidao_federal: "O site oficial não respondeu agora." },
      },
    });
  });

  await buscar(page);

  const empresa = page.getByRole("region", { name: "Empresa" });

  await expect(empresa).toContainText("Consultando nos sites oficiais");
  await expect(card(page, dados.OBJETOS.jaLido)).toContainText(
    "Faltam 2 de 3 documentos",
  );

  responder();

  await expect(empresa).toContainText("Regular, vale até 31/12/2099");
  await expect(empresa).toContainText("O site oficial não respondeu agora.");
  await expect(empresa).not.toContainText("Consultando nos sites oficiais");
  // Com o FGTS consultado, o card do edital já lido atualiza a conta.
  await expect(card(page, dados.OBJETOS.jaLido)).toContainText(
    "Faltam 1 de 3 documentos",
  );
  expect(pedidos).toEqual(["POST"]);
});
