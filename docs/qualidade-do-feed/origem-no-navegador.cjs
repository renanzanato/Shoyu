// Ferramenta de medição (não é código da aplicação): abre as páginas de
// origem num Chromium headless (Playwright) e guarda o texto visível.
// Uso: node origem-no-navegador.cjs pasta_de_saida [numero=url ...]
// Sem pares numero=url, abre a lista de 19/11 abaixo. O número de controle
// vai com "-" no lugar da barra: 13937032000160-1-002205-2026.
const { chromium } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const saida = process.argv[2];
fs.mkdirSync(saida, { recursive: true });

const PAGINAS_DE_19_11 = [
  [
    "01612509000158-1-000372-2024",
    "https://app2.licitardigital.com.br/pesquisa/37929",
  ],
  [
    "08940702000167-1-000041-2026",
    "https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=PMBV&p_idContratacao=2474",
  ],
  ["06376974000150-1-000061-2024", "http://www.comprasjoselandiama.com.br/"],
  [
    "87849923000109-1-000533-2026",
    "https://pregaobanrisul.com.br/editais/0114_2026/355377",
  ],
  [
    "05469845000144-1-000013-2026",
    "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=92867705000072026",
  ],
  [
    "15849540000111-1-000015-2026",
    "https://contratosgov.com.br/Transparencia/DetalhesContratacao?hsCliente=iperon&p_idContratacao=2623",
  ],
  [
    "76208867000107-1-000334-2026",
    "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=98749305000152026",
  ],
  [
    "07237373000120-1-000084-2025",
    "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025",
  ],
  [
    "13937032000160-1-002205-2026",
    "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1098459",
  ],
  [
    "13606702000165-1-000010-2026",
    "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1089594",
  ],
  [
    "34164319000174-1-000098-2026",
    "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908305900352026",
  ],
  ["18557595000146-1-000131-2026", "http://lagoadourada.licitapp.com.br/"],
  [
    "18385120000110-1-000098-2026",
    "https://app2.licitardigital.com.br/pesquisa/119277",
  ],
];

const pares = process.argv.slice(3).map((par) => {
  const igual = par.indexOf("=");
  return [par.slice(0, igual), par.slice(igual + 1)];
});
const paginas = pares.length > 0 ? pares : PAGINAS_DE_19_11;

(async () => {
  const navegador = await chromium.launch();
  const contexto = await navegador.newContext({
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1366, height: 2000 },
  });
  for (const [id, url] of paginas) {
    const pagina = await contexto.newPage();
    const r = { id, url, verificado_em: new Date().toISOString() };
    try {
      const resp = await pagina.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      });
      r.status = resp?.status();
      await pagina
        .waitForLoadState("networkidle", { timeout: 20000 })
        .catch(() => {});
      await pagina.waitForTimeout(4000);
      r.url_final = pagina.url();
      r.titulo = await pagina.title();
      r.texto = (await pagina.innerText("body").catch(() => ""))
        .replace(/\s+\n/g, "\n")
        .slice(0, 20000);
    } catch (e) {
      r.erro = String(e).slice(0, 300);
    }
    fs.writeFileSync(
      path.join(saida, `${id}.json`),
      JSON.stringify(r, null, 2),
    );
    console.log(id, r.status ?? r.erro, r.titulo, (r.texto || "").length);
    await pagina.close();
  }
  await navegador.close();
})();
