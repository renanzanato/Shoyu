import { useEffect, useRef, useState } from "react";
import { filtros, requisitos } from "models/prototipo/painel.js";

const classeDaChance = { Alta: "t-ok", Média: "t-y", "Sem histórico": "t-n" };

function Acoes({ edital, avaliar }) {
  return (
    <div className="acts">
      <button className="btn b3" onClick={() => avaliar(edital, false)}>
        Não me interessa
      </button>
      <button className="btn b1" onClick={() => avaliar(edital, true)}>
        Quero participar
      </button>
    </div>
  );
}

function Cartao({ edital, abrir, avaliar }) {
  return (
    <div
      className="card"
      onClick={(evento) => {
        if (!evento.target.closest("button")) abrir(edital);
      }}
    >
      <div>
        <p className="meta">{`${edital.orgao} · ${edital.modalidade}`}</p>
        <h3>
          <button
            type="button"
            onClick={() => abrir(edital)}
            style={{
              background: "none",
              color: "inherit",
              border: 0,
              padding: 0,
              font: "inherit",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            {edital.titulo}
          </button>
        </h3>
        <p className="meta">
          {`${edital.valor} · propostas até ${edital.prazo}`}
        </p>
        <div className="tags">
          {edital.novo && <span className="tag t-b">novo</span>}
          <span className={`tag ${edital.apta ? "t-ok" : "t-no"}`}>
            {edital.apta ? "você está apta" : "falta documento"}
          </span>
          <span className={`tag ${classeDaChance[edital.chance]}`}>
            {`chance: ${edital.chance.toLowerCase()}`}
          </span>
          {edital.dias <= 7 && (
            <span className="tag t-y">{`prazo: ${edital.dias} dias`}</span>
          )}
        </div>
      </div>
      <Acoes edital={edital} avaliar={avaliar} />
    </div>
  );
}

export default function Editais({ editais, abrir, avaliar }) {
  const [filtro, setFiltro] = useState("todos");
  const visiveis = editais.filter(filtros[filtro].aceita);

  return (
    <>
      <p className="eyebrow">editais compatíveis com o seu ramo</p>
      <h1>Editais</h1>
      <p className="lead">
        O que compram, quanto, até quando e onde, em linguagem simples.
      </p>
      <div className="kpis">
        <div className="kpi hl">
          <p className="eyebrow">novos hoje</p>
          <div className="v">3</div>
        </div>
        <div className="kpi">
          <p className="eyebrow">você está apta</p>
          <div className="v">4</div>
        </div>
        <div className="kpi">
          <p className="eyebrow">prazo em até 7 dias</p>
          <div className="v">2</div>
        </div>
      </div>
      <div className="filters">
        {Object.entries(filtros).map(([id, { titulo }]) => (
          <button
            key={id}
            className={id === filtro ? "chip on" : "chip"}
            aria-pressed={id === filtro}
            onClick={() => setFiltro(id)}
          >
            {titulo}
          </button>
        ))}
      </div>
      <div className="list" id="list">
        {visiveis.length ? (
          visiveis.map((edital) => (
            <Cartao
              key={edital.id}
              edital={edital}
              abrir={abrir}
              avaliar={avaliar}
            />
          ))
        ) : (
          <div className="empty">Nenhum edital neste filtro.</div>
        )}
      </div>
    </>
  );
}

export function DetalheDoEdital({ edital, aberto, fechar, avaliar }) {
  const botaoFechar = useRef(null);

  useEffect(() => {
    if (!aberto) return;
    const focoAnterior = document.activeElement;
    botaoFechar.current?.focus();
    return () => {
      if (focoAnterior?.isConnected) focoAnterior.focus();
    };
  }, [aberto]);

  return (
    <>
      <div className={aberto ? "overlay on" : "overlay"} onClick={fechar} />
      <aside
        className={aberto ? "drawer on" : "drawer"}
        aria-label="Detalhe do edital"
        aria-hidden={!aberto}
        role="dialog"
        aria-modal={aberto || undefined}
        inert={!aberto}
      >
        {edital && (
          <>
            <button
              className="x"
              aria-label="fechar"
              onClick={fechar}
              ref={botaoFechar}
            >
              ×
            </button>
            <p className="eyebrow">
              {edital.modalidade} · {edital.orgao}
            </p>
            <h1 style={{ fontSize: 30 }}>{edital.titulo}</h1>
            <div className="note">{edital.objeto}</div>
            <div className="grid4">
              <div className="cell">
                <div className="k">quanto</div>
                <div className="v">{edital.valor}</div>
              </div>
              <div className="cell">
                <div className="k">até quando</div>
                <div className="v">
                  {edital.prazo} · {edital.dias} dias
                </div>
              </div>
              <div className="cell">
                <div className="k">onde</div>
                <div className="v">{edital.local}</div>
              </div>
              <div className="cell">
                <div className="k">chance de vencer</div>
                <div className="v">{edital.chance}</div>
              </div>
            </div>
            <p className="meta">
              {edital.historico
                ? "Calculada com o histórico de pregões parecidos (exemplo)."
                : "Ainda não há pregões parecidos suficientes para calcular a chance."}
            </p>
            <h4>
              Você está apta?{" "}
              {edital.apta ? (
                <>
                  <mark>Sim</mark>, depois de renovar 1 certidão
                </>
              ) : (
                "Ainda não"
              )}
            </h4>
            <ul className="check">
              {requisitos.map(({ nome, valido }) => (
                <li key={nome}>
                  <span className={valido ? "ic ok" : "ic w"}>
                    {valido ? "✓" : "!"}
                  </span>
                  {nome}
                  {!valido && (
                    <span className="meta">
                      · renove antes de enviar a proposta
                    </span>
                  )}
                </li>
              ))}
              {edital.documentosFaltantes.map((nome) => (
                <li key={nome}>
                  <span className="ic no">×</span>
                  {nome}
                </li>
              ))}
            </ul>
            <Acoes edital={edital} avaliar={avaliar} />
            <p className="meta" style={{ marginTop: 16 }}>
              Edital completo no PNCP · link do órgão (rascunho)
            </p>
          </>
        )}
      </aside>
    </>
  );
}
