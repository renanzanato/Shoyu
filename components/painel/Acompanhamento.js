import { colunasDoFunil, proximaEtapa } from "models/painel.js";

export function SemEmpresa({ oQue }) {
  return (
    <div className="empty">
      Informe o CNPJ da sua empresa no <a href="#inicio">Início</a> para {oQue}.
    </div>
  );
}

export function Funil({ empresa, funil, avancar }) {
  const colunas = colunasDoFunil(funil.etapas, funil.itens);

  return (
    <>
      <p className="eyebrow">oportunidades em andamento</p>
      <h1>Funil</h1>
      <p className="lead">
        Do “quero participar” ao resultado. Avance cada edital quando terminar
        uma etapa.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="montar o seu funil" />
      ) : (
        <div className="kanban" id="kanban">
          {funil.etapas.map((etapa) => {
            const itens = colunas[etapa.id];
            const destino = proximaEtapa(funil.etapas, etapa.id);
            return (
              <div className="col" key={etapa.id}>
                <h5>
                  <span>{etapa.nome}</span>
                  <span>{itens.length}</span>
                </h5>
                {itens.length ? (
                  itens.map((item) => (
                    <div className="kc" key={item.id}>
                      <b>{item.titulo}</b>
                      <span className="meta">{item.resumo}</span>
                      {destino && (
                        <>
                          <br />
                          <button
                            className="mv"
                            onClick={() => avancar(item, destino)}
                          >
                            avançar →
                          </button>
                        </>
                      )}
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
      )}
    </>
  );
}
