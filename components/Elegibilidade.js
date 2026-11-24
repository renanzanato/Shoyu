import Link from "next/link";
import apresentacao from "models/apresentacao.js";

// A decisão de models/elegibilidade.js: a empresa ainda pode mandar uma
// proposta nova? Sempre com o motivo, a fonte e, quando há, o trecho ou o
// aviso que a sustenta, para a pessoa conferir.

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
    <div className={`elegibilidade elegibilidade-${decisao.status}`}>
      <p className="elegibilidade-status">
        <span className="marcador" aria-hidden="true"></span>
        <strong>{decisao.texto}</strong>
      </p>
      <p className="elegibilidade-motivo">{decisao.motivo}</p>
      {decisao.trecho && (
        <p className="elegibilidade-trecho">
          <q>{decisao.trecho}</q>
        </p>
      )}
      <p className="pequeno suave">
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
    <p className={`pequeno fase-na-origem fase-na-origem-${origem.estado}`}>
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

// Os editais que combinam com a empresa, mas não entram em Novas
// oportunidades: restritos a convocados, encerrados, suspensos ou não
// confirmados como abertos.
export function ForaDasNovas({ editais }) {
  if (!editais?.length) return null;

  const titulo =
    editais.length === 1
      ? "1 edital combina, mas ficou fora das novas oportunidades"
      : `${editais.length} editais combinam, mas ficaram fora das novas oportunidades`;

  return (
    <section
      className="fora-das-novas"
      aria-label="Fora das novas oportunidades"
    >
      <details>
        <summary>
          <strong>{titulo}</strong>
        </summary>
        <ul className="lista">
          {editais.map((edital) => (
            <li className="cartao" key={edital.id}>
              <h3>
                <Link href={`/editais/${edital.id}`}>
                  {apresentacao.textoDoResumo(edital.resumo) ??
                    edital.objeto_compra}
                </Link>
              </h3>
              <Elegibilidade decisao={edital.elegibilidade} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
