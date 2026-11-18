// Precisa do servidor no ar (npm run dev).
const URL_DA_PAGINA = "http://localhost:3000/";

test("a página de busca por CNPJ carrega", async () => {
  const resposta = await fetch(URL_DA_PAGINA);
  const html = await resposta.text();

  expect(resposta.status).toBe(200);
  expect(resposta.headers.get("content-type")).toContain("text/html");
  expect(html).toMatch(
    /<title[^>]*>Shoyu - editais para a sua empresa<\/title>/,
  );
  expect(html).toMatch(/<input[^>]+id="cnpj"/);
  expect(html).toContain("Ver oportunidades");
});

test("funciona no celular: tem a meta viewport", async () => {
  const html = await (await fetch(URL_DA_PAGINA)).text();

  expect(html).toMatch(
    /<meta name="viewport" content="width=device-width, initial-scale=1"[^>]*>/,
  );
});

test("as rotas que a página chama respondem", async () => {
  // CNPJ inválido não chega na Receita: a rota responde na hora.
  const cadastro = await fetch("http://localhost:3000/api/v1/empresas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj: "11111111111111" }),
  });

  expect(cadastro.status).toBe(400);
  expect((await cadastro.json()).erro).toContain("inválido");

  const oportunidades = await fetch(
    "http://localhost:3000/api/v1/empresas/11111111111111/oportunidades",
  );

  expect(oportunidades.status).toBe(400);
});

test("sem emoji no código das páginas", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  // Pictogramas, símbolos e o seletor de variação que vira emoji.
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

  const arquivos = [
    "pages/index.js",
    "pages/editais/[id].js",
    "pages/404.js",
    "pages/_app.js",
    "styles/globais.css",
    "models/apresentacao.js",
    "models/busca-por-cnpj.js",
    "components/ListaDeEditais.js",
  ];

  for (const arquivo of arquivos) {
    const conteudo = fs.readFileSync(path.join(process.cwd(), arquivo), "utf8");

    expect({ arquivo, temEmoji: EMOJI.test(conteudo) }).toEqual({
      arquivo,
      temEmoji: false,
    });
  }
});
