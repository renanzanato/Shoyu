/** @type {import("next").NextConfig} */
const config = {
  // O playwright-core (infra/navegador.js) lê o browsers.json dele em tempo
  // de execução, e o rastreamento de arquivos do build não o enxerga. Sem
  // isso, na Vercel, toda rota que carrega o navegador (o cron, por
  // exemplo) cai com "Cannot find module .../browsers.json".
  outputFileTracingIncludes: {
    "/api/**": ["./node_modules/playwright-core/**/*"],
  },
};

if (process.env.NEXT_DIST_DIR) {
  config.distDir = process.env.NEXT_DIST_DIR;
}

module.exports = config;
