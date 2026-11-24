import Cabecalho from "components/Cabecalho.js";
import Logo from "components/Logo.js";

// A página que não existe, quase sempre um edital que saiu do PNCP. É
// estática: sem saber se a pessoa entrou, volta para a busca.
function NaoEncontrada() {
  return (
    <>
      <Cabecalho titulo="Shoyu · Página não encontrada" />
      <header className="topo">
        <Logo />
        <a className="volta" href="/">
          ← Voltar para a busca
        </a>
      </header>
      <main className="edital nao-encontrada">
        <p className="eyebrow">erro 404</p>
        <h1>Não achamos esta página</h1>
        <p className="lead">
          O edital pode ter sido removido do PNCP, ou o endereço está
          incompleto.
        </p>
        <p className="acoes">
          <a className="btn b2" href="/">
            Buscar editais pelo CNPJ
          </a>
        </p>
      </main>
    </>
  );
}

export default NaoEncontrada;
