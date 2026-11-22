import { useEffect, useRef, useState } from "react";
import { NOTA_ALTA, filtros, indicadores } from "models/prototipo/painel.js";

const SELO_DA_IA = "Resumo gerado por IA. Confira o edital original.";

function classeDaNota(nota) {
  if (nota >= NOTA_ALTA) return "t-ok";
  if (nota >= 40) return "t-y";
  return "t-n";
}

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

function EtiquetaDeDocumentos({ pendencias }) {
  if (!pendencias) return null;

  return pendencias.faltam === 0 ? (
    <span className="tag t-ok">documentos em dia</span>
  ) : (
    <span className="tag t-no">
      {pendencias.faltam === 1
        ? "falta 1 documento"
        : `faltam ${pendencias.faltam} documentos`}
    </span>
  );
}

function Prazo({ dias }) {
  if (dias === null || dias > 7) return null;

  const texto =
    dias <= 0
      ? "fecha hoje"
      : dias === 1
        ? "falta 1 dia"
        : `faltam ${dias} dias`;

  return <span className="tag t-y">{texto}</span>;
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
          {`${edital.valor} · propostas até ${edital.prazo} · ${edital.local}`}
        </p>
        <div className="tags">
          <span className={`tag ${classeDaNota(edital.nota)}`}>
            {`encaixe ${edital.nota}/100`}
          </span>
          <EtiquetaDeDocumentos pendencias={edital.pendencias} />
          <Prazo dias={edital.dias} />
          {edital.perto && <span className="tag t-b">perto de você</span>}
        </div>
      </div>
      <Acoes edital={edital} avaliar={avaliar} />
    </div>
  );
}

function SemEmpresa() {
  return (
    <div className="empty">
      Informe o CNPJ da sua empresa no <a href="#inicio">Início</a> para ver os
      editais do seu ramo.
    </div>
  );
}

export default function Editais({
  empresa,
  editais,
  cartoes,
  abrir,
  avaliar,
  carregarMais,
  carregandoMais,
}) {
  const [filtro, setFiltro] = useState("todos");
  const visiveis = cartoes.filter(filtros[filtro].aceita);
  const numeros = indicadores(cartoes);

  return (
    <>
      <p className="eyebrow">editais compatíveis com o seu ramo</p>
      <h1>Editais</h1>
      <p className="lead">
        O que compram, quanto, até quando e onde, em linguagem simples.
      </p>
      {!empresa ? (
        <SemEmpresa />
      ) : (
        <>
          <div className="kpis">
            <div className="kpi hl">
              <p className="eyebrow">abertos para você</p>
              <div className="v">
                {editais.estado === "pronto" ? editais.total : "–"}
              </div>
            </div>
            <div className="kpi">
              <p className="eyebrow">combinam muito</p>
              <div className="v">{numeros.combina}</div>
            </div>
            <div className="kpi">
              <p className="eyebrow">prazo em até 7 dias</p>
              <div className="v">{numeros.prazo}</div>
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
          <div className="list" id="list" aria-live="polite">
            {editais.estado === "carregando" && (
              <div className="empty">Procurando os editais do seu ramo…</div>
            )}
            {editais.estado === "erro" && (
              <div className="empty">
                A consulta está com problema agora. Tente de novo em alguns
                minutos.
              </div>
            )}
            {editais.estado === "pronto" &&
              (visiveis.length ? (
                visiveis.map((edital) => (
                  <Cartao
                    key={edital.id}
                    edital={edital}
                    abrir={abrir}
                    avaliar={avaliar}
                  />
                ))
              ) : (
                <div className="empty">
                  {cartoes.length === 0
                    ? (editais.motivo ??
                      "Nenhum edital aberto combina com a sua empresa agora. Novos editais chegam todo dia.")
                    : "Nenhum edital neste filtro."}
                </div>
              ))}
          </div>
          {editais.estado === "pronto" &&
            editais.pagina < editais.totalPaginas && (
              <button
                className="btn b3"
                style={{ marginTop: 16 }}
                onClick={carregarMais}
                disabled={carregandoMais}
              >
                {carregandoMais ? "Carregando…" : "Ver mais editais"}
              </button>
            )}
        </>
      )}
    </>
  );
}

function SituacaoDosDocumentos({ edital, cnpj }) {
  const checklist = cnpj ? `/editais/${edital.id}?cnpj=${cnpj}` : null;

  if (!edital.pendencias) {
    return (
      <>
        <h4>Você está apta?</h4>
        <p className="meta">
          A Shoyu ainda não leu os documentos que este edital pede.{" "}
          {checklist && (
            <a href={checklist} style={{ color: "var(--azul7)" }}>
              Ler o edital e ver o que falta →
            </a>
          )}
        </p>
      </>
    );
  }

  const { faltam, total } = edital.pendencias;

  return (
    <>
      <h4>
        Você está apta?{" "}
        {faltam === 0 ? (
          <>
            <mark>Sim</mark>, com os {total} documentos pedidos em dia
          </>
        ) : (
          `Ainda não: faltam ${faltam} de ${total} documentos`
        )}
      </h4>
      {checklist && (
        <p className="meta">
          <a href={checklist} style={{ color: "var(--azul7)" }}>
            Ver o checklist completo →
          </a>
        </p>
      )}
    </>
  );
}

export function DetalheDoEdital({ edital, cnpj, aberto, fechar, avaliar }) {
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
            {edital.resumoDaIa && <p className="meta">{SELO_DA_IA}</p>}
            <div className="note">{edital.objeto}</div>
            <div className="grid4">
              <div className="cell">
                <div className="k">quanto</div>
                <div className="v">{edital.valorCompleto}</div>
              </div>
              <div className="cell">
                <div className="k">até quando</div>
                <div className="v">
                  {edital.prazo}
                  {edital.dias !== null && edital.dias >= 0
                    ? ` · ${edital.dias} dias`
                    : ""}
                </div>
              </div>
              <div className="cell">
                <div className="k">onde</div>
                <div className="v">{edital.local}</div>
              </div>
              <div className="cell">
                <div className="k">encaixe</div>
                <div className="v">{edital.nota}/100</div>
              </div>
            </div>
            <p className="meta">Propostas até {edital.prazoCompleto}.</p>
            {edital.motivos.length > 0 && (
              <>
                <h4>Por que combina com você</h4>
                <ul className="check">
                  {edital.motivos.map((motivo) => (
                    <li key={`${motivo.tipo}:${motivo.descricao}`}>
                      <span className="ic ok">✓</span>
                      {motivo.descricao}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <SituacaoDosDocumentos edital={edital} cnpj={cnpj} />
            <Acoes edital={edital} avaliar={avaliar} />
            {edital.linkOriginal && (
              <p className="meta" style={{ marginTop: 16 }}>
                <a
                  href={edital.linkOriginal}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "var(--azul7)" }}
                >
                  Edital completo no site do órgão →
                </a>
              </p>
            )}
          </>
        )}
      </aside>
    </>
  );
}
