// Helpers dos testes de ponta a ponta: este arquivo (rotas que custam) e
// pagina.js (abrir esperando a hidratação; alertas sem o anunciador de
// rotas do Next).
// As rotas que gastam dinheiro: IA (resumos e exigências) e Infosimples
// (certidões). Nos testes de ponta a ponta, nenhuma chega ao servidor sem o
// teste responder por ela: por padrão, o navegador recebe um erro. O teste
// que precisa de uma resposta registra a dele depois (no Playwright, a rota
// registrada por último vale).
const ROTAS_QUE_CUSTAM = [
  "**/api/v1/editais/resumos",
  "**/api/v1/editais/*/exigencias",
  "**/api/v1/empresas/*/certidoes",
];

async function bloquearGastos(page) {
  for (const rota of ROTAS_QUE_CUSTAM) {
    await page.route(rota, (pedido) =>
      pedido.fulfill({
        status: 599,
        json: { erro: "Rota que custa, sem resposta do teste." },
      }),
    );
  }
}

module.exports = { bloquearGastos };
