import ChancePro from "components/painel/Chance.js";
import { Carregando, FalhaAoCarregar } from "components/painel/Estado.js";
import {
  colunasDoFunil,
  etapaAnterior,
  itemDoFunil,
  proximaEtapa,
  calcularValorEmDisputa,
  resumoDosPrazos,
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

function LinkDaFonte({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

// Quem moveu o cartão por último e o resultado que o Shoyu achou no PNCP.
// Resultado com o edital em outra etapa é a divergência: o Shoyu não
// sobrescreve o que a pessoa escolheu, mostra a fonte e deixa ela decidir.
function SituacaoDoCartao({ item, irParaResultado }) {
  const { movidoPor, resultado } = item;

  return (
    <>
      {resultado && !resultado.divergente && (
        <span
          className={`resultado-no-funil ${resultado.texto === "Ganhou" ? "ganhou" : "perdeu"}`}
        >
          {resultado.texto}
        </span>
      )}
      <span className="quem-moveu">
        {movidoPor.texto}
        {movidoPor.fonte && (
          <>
            {" · "}
            <LinkDaFonte href={movidoPor.fonte}>fonte</LinkDaFonte>
          </>
        )}
        {resultado && !resultado.divergente && !movidoPor.fonte && (
          <>
            {" · "}
            <LinkDaFonte href={resultado.fonte}>fonte do resultado</LinkDaFonte>
          </>
        )}
      </span>
      {resultado?.divergente && (
        <div className="divergencia" role="note">
          O PNCP diz que a sua empresa {resultado.texto.toLowerCase()} (
          <LinkDaFonte href={resultado.fonte}>fonte</LinkDaFonte>). O Shoyu
          deixou o edital onde você pôs.{" "}
          <button
            type="button"
            className="mv"
            onClick={() => irParaResultado(item.id)}
          >
            Ir para Resultado
          </button>
        </div>
      )}
    </>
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

function legendaDoValorEmDisputa(valorEmDisputa) {
  if (valorEmDisputa.notas.length === 0) {
    return "Sem os descartados e sem os perdidos.";
  }

  return `Sem os descartados e sem os perdidos. ${valorEmDisputa.notas.join(". ")}.`;
}

export function Funil({
  empresa,
  funil,
  abrir,
  mover,
  remover,
  restaurar,
  agora = new Date(),
  estado = "pronto",
  tentarDeNovo,
  chance,
  estadoDaChance,
  tentarChanceDeNovo,
}) {
  const colunas = colunasDoFunil(funil.etapas, funil.itens, agora);
  const valorEmDisputa =
    empresa && funil.itens.length > 0 ? calcularValorEmDisputa(funil) : null;
  const prazos = empresa ? resumoDosPrazos(funil.itens, agora) : "";

  return (
    <>
      <p className="eyebrow">oportunidades em andamento</p>
      <h1>Funil</h1>
      <p className="lead">
        Do “quero participar” ao resultado. Avance cada edital quando terminar
        uma etapa, ou volte se precisar. Quando o resultado sai no PNCP, o Shoyu
        leva o edital para Resultado e avisa você.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="montar o seu funil" />
      ) : estado === "carregando" ? (
        <Carregando oQue="o funil" />
      ) : estado === "erro" ? (
        <FalhaAoCarregar oQue="o funil" tentarDeNovo={tentarDeNovo} />
      ) : (
        <>
          {valorEmDisputa && (
            <section className="valor-em-disputa" aria-label="Valor em disputa">
              <div className="kpi hl">
                <p className="eyebrow">em disputa</p>
                <div className="v">{valorEmDisputa.texto}</div>
                <p className="meta">
                  {legendaDoValorEmDisputa(valorEmDisputa)}
                </p>
              </div>
              {valorEmDisputa.ganho.notas.length > 0 && (
                <div className="kpi">
                  <p className="eyebrow">ganho</p>
                  <div className="v">{valorEmDisputa.ganho.texto}</div>
                  <p className="meta">{`${valorEmDisputa.ganho.notas.join(". ")}.`}</p>
                </div>
              )}
            </section>
          )}
          {prazos && (
            <p className="prazos-do-funil" role="status">
              {prazos}.
            </p>
          )}
          {funil.itens.length === 0 ? (
            <div className="empty">
              Nenhum edital em andamento. Em{" "}
              <a href="#oportunidades">Oportunidades</a>, escolha “Quero
              participar”.
            </div>
          ) : (
            <div className="kanban" id="kanban">
              {funil.etapas.map((etapa) => {
                const itens = colunas[etapa.id];
                const valor = valorEmDisputa?.porEtapa[etapa.id]?.texto;
                return (
                  <div className="col" key={etapa.id} data-etapa={etapa.id}>
                    <h5>
                      <span>{etapa.nome}</span>
                      <span>{itens.length}</span>
                    </h5>
                    {valor && <p className="meta valor-da-etapa">{valor}</p>}
                    {itens.length ? (
                      itens.map((item) => (
                        <div
                          className={
                            item.pedeAtencao ? "kc pede-atencao" : "kc"
                          }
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
                          <ChancePro
                            chance={chance}
                            estado={estadoDaChance}
                            tentarDeNovo={tentarChanceDeNovo}
                          />
                          <SituacaoDoCartao
                            item={item}
                            irParaResultado={(editalId) =>
                              mover(
                                editalId,
                                funil.etapas.find(
                                  ({ id }) => id === "resultado",
                                ),
                              )
                            }
                          />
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
                      <div className="meta coluna-vazia">vazio</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <Descartados
            itens={funil.descartados.map((item) => itemDoFunil(item, agora))}
            restaurar={restaurar}
          />
        </>
      )}
    </>
  );
}
