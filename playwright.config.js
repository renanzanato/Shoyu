// Testes de ponta a ponta: um navegador de verdade abrindo o Shoyu
// (tests/e2e). Rodam com `npm run test:e2e`, contra o `npm run dev:teste`
// (sobe sozinho na porta de teste se não estiver no ar) e o banco Postgres
// de testes dedicado.
//
// As rotas que gastam dinheiro (IA e Infosimples) são respondidas pelo
// próprio teste, dentro do navegador: o que se testa aqui é a página. Essas
// rotas têm os testes de integração delas (tests/integration).
const { defineConfig } = require("@playwright/test");
const { aplicarAmbienteDeTeste } = require("./infra/ambiente-de-teste.js");

// Isola banco, porta e diretório de build antes de subir os testes e o
// webServer, garantindo paridade com `npm run dev:teste` (sem chaves pagas).
const ambiente = aplicarAmbienteDeTeste();
delete process.env.TRANSPARENCIA_API_KEY;
delete process.env.INFOSIMPLES_TOKEN;

const baseURL = ambiente.urlDeTeste;

module.exports = defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.js",
  // Os testes dividem o banco de testes: um de cada vez.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev:teste",
    url: `${baseURL}/api/v1/status`,
    reuseExistingServer: true,
    timeout: 120_000,
    env: ambiente.env,
  },
});
