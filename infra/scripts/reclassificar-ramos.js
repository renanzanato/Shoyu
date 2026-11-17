// Refaz os ramos de todos os editais já classificados, com as regras atuais
// de config/ramos.json. Rode depois de mudar a lista de ramos ou de palavras.
//
// Uso: npm run ramos:reclassificar (lê o banco de .env.development)
const ramo = require("../../models/ramo.js");

ramo
  .reclassificarTodos()
  .then(({ total, alterados }) => {
    console.log(
      `${total} editais conferidos, ${alterados} com os ramos alterados.`,
    );
  })
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  });
