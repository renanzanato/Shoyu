import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  {
    files: ["**/*.{js,jsx,mjs}"],
    rules: {
      // Cada página carrega a própria folha de estilos pelo _document
      // (ESTILOS_DAS_PAGINAS, pelo caminho). Com <Link>, a navegação no
      // navegador não troca essas folhas: entre páginas, <a> de propósito.
      "@next/next/no-html-link-for-pages": "off",
      // Os painéis buscam dados num useEffect e guardam com setState, o
      // padrão de todo o código atual. Aviso, até a troca por outra forma de
      // carregar.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
  {
    files: ["tests/e2e/**/*.spec.js"],
    rules: {
      // Os specs usam o test de tests/e2e/teste.js, que reprova o teste
      // quando a página lança erro no navegador.
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name='require'][arguments.0.value='@playwright/test']",
          message:
            'Nos specs, use require("./teste.js"): ele reprova o teste quando a página lança erro no navegador.',
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    ".next-teste*/**",
    "out/**",
    "build/**",
    "test-results/**",
    "playwright-report/**",
    // O site em Astro tem as próprias regras (site/package.json: astro check).
    "site/**",
  ]),
]);
