import Head from "next/head";
import Link from "next/link";
import lista from "models/lista-de-documentos.js";

// /documentos/como-obter/<tipo>: o passo a passo dos documentos que não têm
// um site oficial único (models/lista-de-documentos.js). Os que têm, o
// botão "Como obter" já leva direto para o site.
export async function getStaticPaths() {
  return {
    paths: lista.DOCUMENTOS_DA_EMPRESA.filter(
      (documento) => documento.comoObter.passos,
    ).map(({ tipo }) => ({ params: { tipo } })),
    fallback: false,
  };
}

export async function getStaticProps({ params }) {
  const documento = lista.buscar(params.tipo);

  if (!documento?.comoObter.passos) return { notFound: true };

  return {
    props: { nome: documento.nome, passos: documento.comoObter.passos },
  };
}

function ComoObter({ nome, passos }) {
  const titulo = `Como obter: ${nome}`;

  return (
    <main className="pagina">
      <Head>
        <title>{`${titulo} - Shoyu`}</title>
      </Head>
      <p className="voltar">
        <Link href="/documentos">Voltar para os documentos</Link>
      </p>
      <div className="cartao como-obter">
        <h1>{titulo}</h1>
        <ol className="passos">
          {passos.map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
        </ol>
      </div>
    </main>
  );
}

export default ComoObter;
