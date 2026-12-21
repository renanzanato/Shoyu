// Os estados honestos de uma aba do painel: carregando não é vazio, e
// falha não é vazio. Quem carrega diz que está carregando; quem falhou diz
// que falhou e oferece tentar de novo, sem recarregar a página.

export function Carregando({ oQue }) {
  return (
    <div className="empty" role="status">
      Carregando {oQue}…
    </div>
  );
}

export function FalhaAoCarregar({ oQue, tentarDeNovo }) {
  return (
    <div className="empty falha-ao-carregar" role="alert">
      <p>
        Não deu para carregar {oQue} agora. Isso não quer dizer que esteja
        vazio.
      </p>
      {tentarDeNovo && (
        <button type="button" className="btn b2" onClick={tentarDeNovo}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}
