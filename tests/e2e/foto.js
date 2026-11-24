// Foto de uma página do Shoyu com os dados dos testes de ponta a ponta
// (dados.js): a empresa E2E, um edital ainda não lido e um já lido. Para ver
// uma mudança de visual no navegador sem depender do que há no banco de
// desenvolvimento. Não é teste: o Playwright só roda os *.spec.js.
//
//   node tests/e2e/foto.js "/editais/{jaLido}?cnpj={cnpj}" [pasta] [--logado]
//
// {semLeitura}, {jaLido} e {cnpj} viram os ids e o CNPJ preparados. Tira
// duas fotos da página inteira (1280px e 390px de largura) e imprime onde
// salvou. Precisa do `npm run dev` e do banco no ar. As rotas que custam
// (IA e Infosimples) são respondidas aqui, como nos testes. Com --logado, a
// página abre com a sessão de uma conta que acompanha a empresa E2E.
// fotos.js usa as mesmas funções para fotografar todas as páginas oficiais.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

if (fs.existsSync(".env.development")) {
  process.loadEnvFile(".env.development");
}

const { chromium } = require("@playwright/test");
const dados = require("./dados.js");
const conta = require("./conta.js");
const { bloquearGastos } = require("./sem-gasto.js");

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
const TELEFONE = "+5500000000990";
const LARGURAS = { desktop: 1280, celular: 390 };

async function responderGastos(page) {
  await bloquearGastos(page);
  await page.route("**/api/v1/editais/*/exigencias", (rota) =>
    rota.fulfill({ json: dados.LIDAS }),
  );
  await page.route("**/api/v1/empresas/*/certidoes", (rota) =>
    rota.fulfill({ json: { certidoes: {}, falhas: {} } }),
  );
}

// Sem o servidor no ar, o Playwright só diz ERR_CONNECTION_REFUSED no meio
// de uma pilha: melhor dizer o que fazer.
async function exigirServidor() {
  const noAr = await fetch(`${BASE_URL}/api/v1/status`).then(
    (resposta) => resposta.ok,
    () => false,
  );

  if (!noAr) {
    console.error(
      `O Shoyu não responde em ${BASE_URL}. Suba o npm run dev antes (ou aponte PLAYWRIGHT_BASE_URL para outro servidor).`,
    );
    process.exit(1);
  }
}

// Troca {semLeitura}, {jaLido} e {cnpj} pelos dados preparados.
function endereco(rota, preparado) {
  return rota
    .replaceAll("{semLeitura}", preparado.ids.semLeitura)
    .replaceAll("{jaLido}", preparado.ids.jaLido)
    .replaceAll("{cnpj}", dados.CNPJ);
}

// desktop.png e celular.png da página inteira em `pasta`; devolve os
// caminhos.
async function fotografar(navegador, url, pasta, { logado = false } = {}) {
  const arquivos = [];

  for (const [nome, largura] of Object.entries(LARGURAS)) {
    const contexto = await navegador.newContext({
      viewport: { width: largura, height: 900 },
    });
    if (logado) {
      await conta.entrar(contexto, TELEFONE, { cnpj: dados.CNPJ });
    }
    const page = await contexto.newPage();
    await responderGastos(page);
    await page.goto(BASE_URL + url, { waitUntil: "networkidle" });

    const arquivo = path.join(pasta, `${nome}.png`);
    await page.screenshot({ path: arquivo, fullPage: true });
    arquivos.push(arquivo);
    await contexto.close();
  }

  return arquivos;
}

async function main() {
  const argumentos = process.argv.slice(2);
  const logado = argumentos.includes("--logado");
  const [rota, pasta = fs.mkdtempSync(path.join(os.tmpdir(), "shoyu-foto-"))] =
    argumentos.filter((argumento) => argumento !== "--logado");

  if (!rota) {
    console.error(
      'Uso: node tests/e2e/foto.js "/editais/{jaLido}?cnpj={cnpj}" [pasta] [--logado]',
    );
    process.exit(1);
  }

  await exigirServidor();
  const preparado = await dados.preparar();
  const navegador = await chromium.launch();

  try {
    const arquivos = await fotografar(
      navegador,
      endereco(rota, preparado),
      pasta,
      { logado },
    );
    arquivos.forEach((arquivo) => console.log(arquivo));
  } finally {
    await navegador.close();
    if (logado) await conta.apagarConta(TELEFONE);
    await dados.limpar();
  }
}

if (require.main === module) {
  main().then(
    () => process.exit(0),
    (erro) => {
      console.error(erro);
      process.exit(1);
    },
  );
}

module.exports = {
  TELEFONE,
  endereco,
  exigirServidor,
  fotografar,
};
