import Head from "next/head";

const FONTE_GOOGLE =
  "https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;0,9..144,700;1,9..144,600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=Courier+Prime:wght@400;700&display=swap";

export default function Cabecalho({ titulo, descricao, estilo }) {
  return (
    <Head>
      <title>{titulo}</title>
      {descricao && <meta name="description" content={descricao} />}
      <link rel="icon" href="/prototipo/assets/icone.svg" />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={FONTE_GOOGLE} />
      <link rel="stylesheet" href="/prototipo/css/tokens.css" />
      <link rel="stylesheet" href={`/prototipo/css/${estilo}.css`} />
    </Head>
  );
}
