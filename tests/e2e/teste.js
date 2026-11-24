// O `test` dos specs de ponta a ponta: o do Playwright, mais uma guarda que
// reprova o teste quando a página lança erro no navegador (pageerror). Sem
// ela, um TypeError num componente só aparece como "elemento não
// encontrado" depois do timeout, e o erro de verdade fica no overlay do
// Next. Os specs importam daqui (eslint.config.mjs cobra).
const base = require("@playwright/test");

const test = base.test.extend({
  errosDoNavegador: [
    async ({ page }, use) => {
      const erros = [];
      page.on("pageerror", (erro) => erros.push(erro));

      await use(erros);

      if (erros.length > 0) {
        throw new Error(
          `A página lançou ${erros.length} erro(s) no navegador:\n\n${erros
            .map((erro) => erro.stack ?? String(erro))
            .join("\n\n")}`,
        );
      }
    },
    { auto: true },
  ],
});

module.exports = { test, expect: base.expect };
