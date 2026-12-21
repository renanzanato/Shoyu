import { useEffect, useRef, useState } from "react";
import ChancePro from "components/painel/Chance.js";
import {
  classeDoEncaixe,
  filtros,
  indicadores,
  prontidao,
} from "models/painel.js";

const SELO_DA_IA = "Resumo gerado por IA. Confira o edital original.";

const CLASSE_DA_ELEGIBILIDADE = {
  aberto: "t-ok",
  nao_avaliado: "t-b",
  prazo_encerrado: "t-no",
  suspensa: "t-no",
};

const CLASSE_DA_ORIGEM = {
  aceitando: "t-ok",
  nao_aceitando: "t-no",
};

function LinkExterno({ href, children }) {
  if (!href) return children;

  return (
    <a
      className="link-externo"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}

// A Elegibilidade sempre com motivo, Fonte e Confirmação na origem
// (models/painel.js, elegibilidadeDoEdital). No detalhe, a frase completa
// da origem vem junto.
function Elegibilidade({ elegibilidade, completa = false }) {
  const { texto, status, motivo, fonte, origem } = elegibilidade;

  return (
    <div className="elegibilidade-do-edital" data-status={status}>
      <div className="tags">
        <span className={`tag ${CLASSE_DA_ELEGIBILIDADE[status] ?? "t-y"}`}>
          {texto}
        </span>
        <span
          className={`tag ${CLASSE_DA_ORIGEM[origem.estado] ?? "t-n"}`}
          title={origem.descricao}
        >
          {`na origem: ${origem.rotulo}`}
        </span>
      </div>
      <p className="meta">{motivo}</p>
      <p className="meta">
        Fonte: <LinkExterno href={fonte.link}>{fonte.nome}</LinkExterno>
      </p>
      {completa && (
        <p className="meta">
          {origem.descricao}
          {origem.link && (
            <>
              {" "}
              <LinkExterno href={origem.link}>Ver na plataforma</LinkExterno>
            </>
          )}
        </p>
      )}
    </div>
  );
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

function Cartao({
  edital,
  abrir,
  avaliar,
  chance,
  estadoDaChance,
  tentarChanceDeNovo,
}) {
  return (
    <div
      className="card"
      data-edital={edital.id}
      onClick={(evento) => {
        if (!evento.target.closest("button, a")) abrir(edital);
      }}
    >
      <div>
        <p className="meta">{`${edital.orgao} · ${edital.modalidade}`}</p>
        <h3>
          <button
            type="button"
            className="abrir-edital"
            onClick={() => abrir(edital)}
          >
            {edital.titulo}
          </button>
        </h3>
        <p className="meta">
          {`${edital.valor} · propostas até ${edital.prazo} · ${edital.local}`}
        </p>
        <div className="tags">
          <span className={`tag ${classeDoEncaixe(edital.nota)}`}>
            {`encaixe ${edital.nota}/100`}
          </span>
          <EtiquetaDeDocumentos pendencias={edital.pendencias} />
          <Prazo dias={edital.dias} />
          {edital.perto && <span className="tag t-b">perto de você</span>}
          {edital.resumoDaIa && <span className="tag t-n">resumo por IA</span>}
        </div>
        <Elegibilidade elegibilidade={edital.elegibilidade} />
        <ChancePro
          chance={chance}
          estado={estadoDaChance}
          tentarDeNovo={tentarChanceDeNovo}
        />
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

// Os editais que combinam, mas não entram em novas oportunidades
// (fora_das_novas), recolhidos no fim da lista.
function ForaDasNovas({ itens }) {
  if (itens.length === 0) return null;

  return (
    <section
      className="fora-das-novas"
      aria-label="Fora das novas oportunidades"
    >
      <details>
        <summary>
          <strong>Fora das novas oportunidades</strong>
          <span className="meta">
            {itens.length === 1
              ? " · 1 edital combina, mas não recebe proposta nova agora"
              : ` · ${itens.length} editais combinam, mas não recebem proposta nova agora`}
          </span>
        </summary>
        <div className="list lista-das-fora-das-novas">
          {itens.map((item) => (
            <div
              className="card sem-clique"
              key={item.id}
              data-edital={item.id}
            >
              <div>
                <h3>
                  <a className="link-do-titulo" href={item.link}>
                    {item.titulo}
                  </a>
                </h3>
                <p className="meta">{`encaixe ${item.nota}/100`}</p>
                <Elegibilidade elegibilidade={item.elegibilidade} />
              </div>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

function Indicador({ titulo, valor, sobre }) {
  return (
    <div className="kpi">
      <p className="eyebrow">{titulo}</p>
      <div className="v">{valor}</div>
      {sobre && <p className="meta">{sobre}</p>}
    </div>
  );
}

export default function Editais({
  empresa,
  editais,
  cartoes,
  foraDasNovas,
  abrir,
  avaliar,
  carregarMais,
  carregandoMais,
  tentarDeNovo,
  chance,
  estadoDaChance,
  tentarChanceDeNovo,
}) {
  const [filtro, setFiltro] = useState("todos");
  const visiveis = cartoes.filter(filtros[filtro].aceita);
  const numeros = indicadores(cartoes, editais);

  return (
    <>
      <p className="eyebrow">editais compatíveis com o seu ramo</p>
      <h1>Oportunidades</h1>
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
            <Indicador
              titulo="combinam muito"
              valor={numeros.combina}
              sobre={numeros.sobre}
            />
            <Indicador
              titulo="prazo em até 7 dias"
              valor={numeros.prazo}
              sobre={numeros.sobre}
            />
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
              <div className="empty falha-ao-carregar" role="alert">
                <p>
                  Não deu para carregar as oportunidades agora. Isso não quer
                  dizer que não haja edital para a sua empresa.
                </p>
                {tentarDeNovo && (
                  <button
                    type="button"
                    className="btn b2"
                    onClick={tentarDeNovo}
                  >
                    Tentar de novo
                  </button>
                )}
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
                    chance={chance}
                    estadoDaChance={estadoDaChance}
                    tentarChanceDeNovo={tentarChanceDeNovo}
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
                className="btn b3 ver-mais-editais"
                onClick={carregarMais}
                disabled={carregandoMais}
              >
                {carregandoMais ? "Carregando…" : "Ver mais editais"}
              </button>
            )}
          {editais.estado === "pronto" && <ForaDasNovas itens={foraDasNovas} />}
        </>
      )}
    </>
  );
}

const ICONE_DOS_DOCUMENTOS = { em_dia: "ok", faltando: "no", nao_lidos: "w" };

// A Prontidão que o painel já sabe dizer: situação cadastral e documentos
// lidos. Documentos em dia não querem dizer que a empresa está pronta: o
// resto é conferido no checklist completo da página do edital.
function Prontidao({ edital, empresa }) {
  if (!empresa) return null;

  const { situacao, documentos, falta, link } = prontidao(edital, empresa);

  return (
    <section aria-label="Prontidão">
      <h4>Prontidão</h4>
      <ul className="check">
        <li>
          <span
            className={`ic ${situacao.ok ? "ok" : "no"}`}
            aria-hidden="true"
          ></span>
          {situacao.texto}
        </li>
        <li>
          <span
            className={`ic ${ICONE_DOS_DOCUMENTOS[documentos.estado]}`}
            aria-hidden="true"
          ></span>
          {documentos.texto}
        </li>
      </ul>
      <p className="meta">
        {falta}{" "}
        <a className="link-externo" href={link}>
          Ver o checklist completo de Prontidão →
        </a>
      </p>
    </section>
  );
}

// acoes: os botões do fim (por padrão, "Não me interessa" e "Quero
// participar"; para um edital do funil, voltar, avançar e remover). Um
// edital do funil que não está na página carregada chega com carregando
// (enquanto GET /api/v1/editais/<id> não volta) ou erro.
export function DetalheDoEdital({
  edital,
  empresa,
  aberto,
  fechar,
  avaliar,
  acoes,
  chance,
  estadoDaChance,
  tentarChanceDeNovo,
}) {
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
            <h1 className="titulo-do-detalhe">{edital.titulo}</h1>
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
                <div className="v">
                  {edital.nota === null ? "—" : `${edital.nota}/100`}
                </div>
              </div>
            </div>
            <p className="meta">Propostas até {edital.prazoCompleto}.</p>
            {edital.carregando ? (
              <p className="meta" role="status">
                Carregando a Elegibilidade e a Prontidão…
              </p>
            ) : edital.erro ? (
              <p className="meta" role="alert">
                {edital.erro}
              </p>
            ) : (
              <>
                <h4>Elegibilidade</h4>
                <Elegibilidade elegibilidade={edital.elegibilidade} completa />
              </>
            )}
            {edital.motivos.length > 0 && (
              <>
                <h4>Por que combina com você</h4>
                <ul className="check">
                  {edital.motivos.map((motivo) => (
                    <li key={`${motivo.tipo}:${motivo.descricao}`}>
                      <span className="ic ok" aria-hidden="true"></span>
                      {motivo.descricao}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!edital.carregando && !edital.erro && (
              <Prontidao edital={edital} empresa={empresa} />
            )}
            {empresa && (
              <>
                <h4>Chance de vitória</h4>
                <ChancePro
                  chance={chance}
                  estado={estadoDaChance}
                  tentarDeNovo={tentarChanceDeNovo}
                />
              </>
            )}
            {acoes ?? <Acoes edital={edital} avaliar={avaliar} />}
            {edital.linkOriginal && (
              <p className="meta link-do-edital-original">
                <a
                  className="link-externo"
                  href={edital.linkOriginal}
                  target="_blank"
                  rel="noopener noreferrer"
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
