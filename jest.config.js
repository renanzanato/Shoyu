const fs = require("node:fs");
const nextJest = require("next/jest.js");

// Os testes de integração usam o mesmo banco do ambiente de desenvolvimento.
if (fs.existsSync(".env.development")) {
  process.loadEnvFile(".env.development");
}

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
  testPathIgnorePatterns: ["/node_modules/", "<rootDir>/tests/e2e/"],
  // Os testes de integração dividem o mesmo banco: em paralelo, um apaga o
  // que o outro acabou de gravar. Vale também para quem chama npx jest direto.
  maxWorkers: 1,
});
