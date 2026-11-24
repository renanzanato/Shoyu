// A decisão de models/elegibilidade.js: a empresa ainda pode mandar uma
// proposta nova? Sempre com o motivo, a fonte e, quando há, o trecho ou o
// aviso que a sustenta, para a pessoa conferir. As classes são do visual
// unificado (public/css/edital.css).

function LinkExterno({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export default function Elegibilidade({ decisao }) {
  if (!decisao) return null;

  return (
    <div className={`decisao decisao-${decisao.status}`}>
      <p className="decisao-status">
        <span className="ponto" aria-hidden="true"></span>
        <strong>{decisao.texto}</strong>
      </p>
      <p className="decisao-motivo">{decisao.motivo}</p>
      {decisao.trecho && (
        <p className="decisao-trecho">
          <q>{decisao.trecho}</q>
        </p>
      )}
      <p className="fonte">
        Fonte:{" "}
        <LinkExterno href={decisao.fonte.link}>
          {decisao.fonte.nome}
        </LinkExterno>
      </p>
      <FaseNaOrigem origem={decisao.origem} soNaoConfirmada />
    </div>
  );
}

// O que se sabe da plataforma de origem (models/confirmacao-na-origem.js),
// na frase que o model monta. Com soNaoConfirmada, só aparece quando não
// há confirmação: a confirmada já está no motivo da decisão.
export function FaseNaOrigem({ origem, soNaoConfirmada = false }) {
  if (!origem?.descricao) return null;
  if (soNaoConfirmada && origem.estado !== "nao_confirmado") return null;

  return (
    <p className={`origem origem-${origem.estado}`}>
      {origem.descricao}
      {origem.fonte?.link && origem.estado !== "nao_confirmado" && (
        <>
          {" "}
          <LinkExterno href={origem.fonte.link}>Ver na plataforma</LinkExterno>
        </>
      )}
    </p>
  );
}
