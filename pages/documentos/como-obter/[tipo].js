import Cabecalho from "components/Cabecalho.js";
import Logo from "components/Logo.js";
import {
  DOCUMENTOS_DA_EMPRESA,
  buscarDocumentoDaEmpresa,
} from "models/prontidao.js";

// /documentos/como-obter/<tipo>: o passo a passo dos documentos que não têm
// um site oficial único (models/prontidao.js). Os que têm, o botão "Como
// obter" da aba Documentos do painel já leva direto para o site.
export async function getStaticPaths() {
  return {
    paths: DOCUMENTOS_DA_EMPRESA.filter(
      (documento) => documento.comoObter.passos,
    ).map(({ tipo }) => ({ params: { tipo } })),
    fallback: false,
  };
}

export async function getStaticProps({ params }) {
  const documento = buscarDocumentoDaEmpresa(params.tipo);

  if (!documento?.comoObter?.passos) return { notFound: true };

  return {
    props: { nome: documento.nome, passos: documento.comoObter.passos },
  };
}

function ComoObter({ nome, passos }) {
  const titulo = `Como obter: ${nome}`;

  return (
    <>
      <Cabecalho titulo={`Shoyu · ${titulo}`} />
      <header className="topo">
        <Logo />
        <a className="volta" href="/app#documentos">
          ← Voltar para os documentos
        </a>
      </header>
      <main className="guia">
        <p className="eyebrow">passo a passo</p>
        <h1>{titulo}</h1>
        <p className="lead">
          Quando tiver o PDF, envie na aba Documentos do painel: o Shoyu guarda
          o arquivo e avisa antes de vencer.
        </p>
        <ol className="passos">
          {passos.map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
        </ol>
        <a className="btn b2" href="/app#documentos">
          Ir para os documentos
        </a>
      </main>
    </>
  );
}

export default ComoObter;
