const fs = require("node:fs");

// Os testes de integração usam o mesmo banco do ambiente de desenvolvimento.
if (fs.existsSync(".env.development")) {
  process.loadEnvFile(".env.development");
}

module.exports = {};
