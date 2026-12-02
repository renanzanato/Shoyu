const nextJest = require("next/jest.js");
const { aplicarAmbienteDeTeste } = require("./infra/ambiente-de-teste.js");

// Os testes usam banco, porta e diretório de build próprios, isolados do
// desenvolvimento.
aplicarAmbienteDeTeste();

// O next/jest faz o Jest entender os arquivos de pages/ (import/export),
// para os testes poderem chamar os endpoints direto.
const criarConfiguracaoDoJest = nextJest({ dir: "." });

module.exports = criarConfiguracaoDoJest({
  // Mesmo atalho do jsconfig.json: import "infra/database.js".
  moduleDirectories: ["node_modules", "<rootDir>"],
  globalSetup: "<rootDir>/tests/global-setup.js",
  setupFiles: ["<rootDir>/tests/sem-ia-de-verdade.js"],
  // Os testes de ponta a ponta rodam no navegador, pelo Playwright
  // (npm run test:e2e), não no Jest.
  testPathIgnorePatterns: [
    "/node_modules/",
    "/\\.next-teste",
    "<rootDir>/tests/e2e/",
    // O site em Astro (site/) não tem testes no Jest.
    "<rootDir>/site/",
  ],
  watchPathIgnorePatterns: ["/\\.next-teste"],
  // Os testes de integração dividem o banco da execução: em paralelo, um
  // apaga o que o outro acabou de gravar. Vale também para quem chama npx jest
  // direto. Para rodar em paralelo, use POSTGRES_DB_TESTE + PORTA_DE_TESTE.
  maxWorkers: 1,
});
