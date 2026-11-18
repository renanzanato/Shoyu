import Head from "next/head";
import "../styles/globais.css";

function Shoyu({ Component, pageProps }) {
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
