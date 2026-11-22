import Document, { Head, Html, Main, NextScript } from "next/document";

const ESTILOS_DO_PROTOTIPO = {
  "/prototipo": "landing",
  "/prototipo/entrar": "auth",
  "/prototipo/cadastro": "auth",
  "/prototipo/app": "app",
};

const FONTES_DO_PROTOTIPO =
  "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;0,9..144,700;1,9..144,600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=Courier+Prime:wght@400;700&display=swap";

export default function Documento({ estiloDoPrototipo }) {
  return (
    <Html lang="pt-BR">
      <Head>
        {estiloDoPrototipo && (
          <>
            <link rel="icon" href="/prototipo/assets/icone.svg" />
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link
              rel="preconnect"
              href="https://fonts.gstatic.com"
              crossOrigin=""
            />
            <link rel="stylesheet" href={FONTES_DO_PROTOTIPO} />
            <link rel="stylesheet" href="/prototipo/css/tokens.css" />
            <link
              rel="stylesheet"
              href={`/prototipo/css/${estiloDoPrototipo}.css`}
            />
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
    estiloDoPrototipo: ESTILOS_DO_PROTOTIPO[contexto.pathname],
  };
};
