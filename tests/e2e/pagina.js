// Abrir páginas e achar alertas sem cair nas pegadinhas do Next.js.
const { expect } = require("@playwright/test");

// Abre a página e espera o React hidratar (pages/_app.js marca o <html>).
// Antes disso, o que se digita num campo controlado se perde e um clique
// manda o formulário sem o JavaScript da página.
async function abrir(page, url) {
  await page.goto(url);
  await expect(page.locator("html")).toHaveAttribute("data-hidratada", "true");
}

// Os alertas da página. O Next põe em toda página um anunciador de rotas
// com role="alert" (#__next-route-announcer__), que getByRole("alert")
// também acha.
function alertas(page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

// O cartão de um edital (components/painel/Editais.js) pelo id, dentro de
// `onde`. Pelo texto não dá: "OUTRO 1" também acha "OUTRO 10".
function cartao(onde, id) {
  return onde.locator(`.card[data-edital="${id}"]`);
}

module.exports = { abrir, alertas, cartao };
