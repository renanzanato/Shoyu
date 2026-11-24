import Document, { Head, Html, Main, NextScript } from "next/document";

// As páginas no visual unificado do Shoyu e a folha de estilos de cada uma
// (public/css/, sempre junto com tokens.css). As outras páginas ainda usam a
// folha antiga (styles/globais.css) até serem migradas. A antiga entra pelo
// _app.js e vale também nestas páginas até a issue #15: uma classe com o
// mesmo nome herda as regras dela (tests/unit/estilos-legados.test.js).
export const ESTILOS_DAS_PAGINAS = {
  "/": "landing",
  "/entrar": "auth",
  "/cadastro": "auth",
  "/app": "app",
  "/documentos/como-obter/[tipo]": "guia",
  "/editais/[id]": "edital",
  // O edital inexistente cai aqui: mesma folha da página do edital.
  "/404": "edital",
};

const FONTES =
  "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;0,9..144,700;1,9..144,600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=Courier+Prime:wght@400;700&display=swap";

export default function Documento({ estilo }) {
  return (
    <Html lang="pt-BR">
      <Head>
        {estilo && (
          <>
            <link rel="icon" href="/assets/icone.svg" />
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link
              rel="preconnect"
              href="https://fonts.gstatic.com"
              crossOrigin=""
            />
            <link rel="stylesheet" href={FONTES} />
            <link rel="stylesheet" href="/css/tokens.css" />
            <link rel="stylesheet" href={`/css/${estilo}.css`} />
          </>
        )}
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}

Documento.getInitialProps = async function (contexto) {
  const props = await Document.getInitialProps(contexto);
  return {
    ...props,
    estilo: ESTILOS_DAS_PAGINAS[contexto.pathname],
  };
};
