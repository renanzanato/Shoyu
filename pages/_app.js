import Head from "next/head";
import { useEffect } from "react";
import "../styles/globais.css";

function Shoyu({ Component, pageProps }) {
  // Marca a página como hidratada: os testes de ponta a ponta esperam por
  // isso antes de digitar (tests/e2e/pagina.js).
  useEffect(() => {
    document.documentElement.dataset.hidratada = "true";
  }, []);

  return (
    <>
      <Head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1"
          key="viewport"
        />
      </Head>
      <Component {...pageProps} />
    </>
  );
}

export default Shoyu;
