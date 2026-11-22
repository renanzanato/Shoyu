// Testes de ponta a ponta: um navegador de verdade abrindo o Shoyu
// (tests/e2e). Rodam com `npm run test:e2e`, contra o `npm run dev` (sobe
// sozinho se não estiver no ar) e o banco de desenvolvimento.
//
// As rotas que gastam dinheiro (IA e Infosimples) são respondidas pelo
// próprio teste, dentro do navegador: o que se testa aqui é a página. Essas
// rotas têm os testes de integração delas (tests/integration).
const fs = require("node:fs");
const { defineConfig } = require("@playwright/test");

// Os testes preparam os dados direto no banco de desenvolvimento.
if (fs.existsSync(".env.development")) {
  process.loadEnvFile(".env.development");
}

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

module.exports = defineConfig({
  testDir: "tests/e2e",
  // Os testes dividem o mesmo banco: um de cada vez.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: `${baseURL}/api/v1/status`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
