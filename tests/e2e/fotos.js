// Fotos de todas as páginas oficiais (paginas-oficiais.js), com os dados
// dos testes de ponta a ponta: uma pasta por página, com desktop.png e
// celular.png. Para comparar o visual antes e depois de uma mudança com
// comparar-fotos.js (o passo a passo está em .claude/skills/run/SKILL.md).
// Não é teste: o Playwright só roda os *.spec.js.
//
//   node tests/e2e/fotos.js <pasta>
//
// Precisa do banco e do servidor de teste no ar (npm run dev:teste, ou outro
// em URL_DE_TESTE / PLAYWRIGHT_BASE_URL).
const fs = require("node:fs");
const path = require("node:path");
const { aplicarAmbienteDeTeste } = require("../../infra/ambiente-de-teste.js");

aplicarAmbienteDeTeste();

const { chromium } = require("@playwright/test");
const conta = require("./conta.js");
const dados = require("./dados.js");
const { TELEFONE, endereco, exigirServidor, fotografar } = require("./foto.js");
const { PAGINAS_OFICIAIS } = require("./paginas-oficiais.js");

async function main() {
  const [pasta] = process.argv.slice(2);

  if (!pasta) {
    console.error("Uso: node tests/e2e/fotos.js <pasta>");
    process.exit(1);
  }

  await exigirServidor();
  const preparado = await dados.preparar();
  const navegador = await chromium.launch();

  try {
    for (const pagina of PAGINAS_OFICIAIS) {
      const destino = path.join(pasta, pagina.nome);
      fs.mkdirSync(destino, { recursive: true });
      await fotografar(navegador, endereco(pagina.url, preparado), destino, {
        logado: pagina.logado,
      });
      console.log(destino);
    }
  } finally {
    await navegador.close();
    await conta.apagarConta(TELEFONE);
    await dados.limpar();
  }
}

main().then(
  () => process.exit(0),
  (erro) => {
    console.error(erro);
    process.exit(1);
  },
);
