import { useEffect } from "react";
import { SemEmpresa } from "components/painel/Acompanhamento.js";
import { avisoParaTela } from "models/painel.js";

// A aba Avisos: o que o Shoyu avisou por conta própria, só eventos com prazo
// ou resultado (ADR 0003). O link do e-mail abre /app#aviso-<id>, e o aviso
// fica em destaque.
export default function Avisos({ empresa, avisos, emFoco, marcarLido }) {
  useEffect(() => {
    if (!emFoco) return;
    document
      .getElementById(`aviso-${emFoco}`)
      ?.scrollIntoView({ block: "center" });
  }, [emFoco, avisos]);

  return (
    <>
      <p className="eyebrow">o que o Shoyu viu por você</p>
      <h1>Avisos</h1>
      <p className="lead">
        Quando sai o resultado de um edital do seu Funil, ou quando o Shoyu para
        no Compras.gov.br e precisa de você, ele avisa aqui e por e-mail.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="receber avisos" />
      ) : avisos.length === 0 ? (
        <div className="empty">Nenhum aviso por enquanto.</div>
      ) : (
        <ul className="avisos">
          {avisos.map(avisoParaTela).map((aviso) => (
            <li
              key={aviso.id}
              id={`aviso-${aviso.id}`}
              data-aviso={aviso.id}
              className={[
                "aviso-do-shoyu",
                aviso.lido ? null : "nao-lido",
                aviso.id === emFoco ? "em-foco" : null,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <b>{aviso.titulo}</b>
              <span className="meta">
                {aviso.edital} · {aviso.quando}
              </span>
              <p>
                {aviso.detalhe}{" "}
                {aviso.fora ? (
                  <a
                    href={aviso.link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {aviso.textoDoLink}
                  </a>
                ) : (
                  <a href={aviso.link}>{aviso.textoDoLink}</a>
                )}
              </p>
              {!aviso.lido && (
                <button
                  type="button"
                  className="btn b3"
                  onClick={() => marcarLido(aviso.id)}
                >
                  Marcar como lido
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
