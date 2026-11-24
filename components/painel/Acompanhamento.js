import {
  colunasDoFunil,
  etapaAnterior,
  itemDoFunil,
  proximaEtapa,
} from "models/painel.js";

export function SemEmpresa({ oQue }) {
  return (
    <div className="empty">
      Informe o CNPJ da sua empresa no <a href="#inicio">Início</a> para {oQue}.
    </div>
  );
}

// Voltar, avançar e remover um edital do funil: no cartão do kanban e no
// detalhe do edital.
export function AcoesDoFunil({ etapas, editalId, etapa, mover, remover }) {
  const anterior = etapaAnterior(etapas, etapa);
  const proxima = proximaEtapa(etapas, etapa);

  return (
    <div className="acoes-do-funil">
      {anterior && (
        <button
          type="button"
          className="mv"
          onClick={() => mover(editalId, anterior)}
        >
          ← voltar
        </button>
      )}
      {proxima && (
        <button
          type="button"
          className="mv"
          onClick={() => mover(editalId, proxima)}
        >
          avançar →
        </button>
      )}
      <button
        type="button"
        className="mv remover"
        onClick={() => remover(editalId)}
      >
        remover
      </button>
    </div>
  );
}

// Os editais que a empresa descartou, recolhidos abaixo do kanban: "Restaurar"
// devolve o edital para Oportunidades.
function Descartados({ itens, restaurar }) {
  if (itens.length === 0) return null;

  return (
    <section className="descartados-do-funil" aria-label="Descartados">
      <details>
        <summary>
          <strong>Descartados</strong>
          <span className="meta">
            {itens.length === 1
              ? " · 1 edital que você não quis"
              : ` · ${itens.length} editais que você não quis`}
          </span>
        </summary>
        <ul>
          {itens.map((item) => (
            <li className="descartado" key={item.id} data-edital={item.id}>
              <div>
                <b>{item.titulo}</b>
                <span className="meta">{item.resumo}</span>
              </div>
              <button
                type="button"
                className="btn b3"
                onClick={() => restaurar(item.id)}
              >
                Restaurar
              </button>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function Funil({ empresa, funil, abrir, mover, remover, restaurar }) {
  const colunas = colunasDoFunil(funil.etapas, funil.itens);

  return (
    <>
      <p className="eyebrow">oportunidades em andamento</p>
      <h1>Funil</h1>
      <p className="lead">
        Do “quero participar” ao resultado. Avance cada edital quando terminar
        uma etapa, ou volte se precisar.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="montar o seu funil" />
      ) : (
        <>
          <div className="kanban" id="kanban">
            {funil.etapas.map((etapa) => {
              const itens = colunas[etapa.id];
              return (
                <div className="col" key={etapa.id} data-etapa={etapa.id}>
                  <h5>
                    <span>{etapa.nome}</span>
                    <span>{itens.length}</span>
                  </h5>
                  {itens.length ? (
                    itens.map((item) => (
                      <div
                        className="kc"
                        key={item.id}
                        data-edital={item.id}
                        onClick={(evento) => {
                          if (!evento.target.closest("button, a")) {
                            abrir(item.id);
                          }
                        }}
                      >
                        <b>
                          <button
                            type="button"
                            className="abrir-do-funil"
                            onClick={() => abrir(item.id)}
                          >
                            {item.titulo}
                          </button>
                        </b>
                        <span className="meta">{item.resumo}</span>
                        <AcoesDoFunil
                          etapas={funil.etapas}
                          editalId={item.id}
                          etapa={item.etapa}
                          mover={mover}
                          remover={remover}
                        />
                      </div>
                    ))
                  ) : (
                    <div className="meta" style={{ padding: 8 }}>
                      vazio
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <Descartados
            itens={funil.descartados.map(itemDoFunil)}
            restaurar={restaurar}
          />
        </>
      )}
    </>
  );
}
