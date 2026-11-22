import Head from "next/head";

export default function Cabecalho({ titulo, descricao }) {
  return (
    <Head>
      <title>{titulo}</title>
      {descricao && <meta name="description" content={descricao} />}
    </Head>
  );
}
