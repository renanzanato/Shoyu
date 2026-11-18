import Head from "next/head";
import Link from "next/link";

function NaoEncontrada() {
  return (
    <main className="pagina">
      <Head>
        <title>Página não encontrada - Shoyu</title>
      </Head>
      <div className="cartao">
        <h1>Não achamos esta página</h1>
        <p className="suave">
          O edital pode ter sido removido do PNCP, ou o endereço está
          incompleto.
        </p>
        <Link className="botao" href="/">
          Buscar editais pelo CNPJ
        </Link>
      </div>
    </main>
  );
}

export default NaoEncontrada;
