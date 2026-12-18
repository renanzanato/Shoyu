import { useEffect, useRef, useSyncExternalStore } from "react";
import Logo from "components/Logo.js";
import { formatarCnpj } from "models/apresentacao.js";
import { TAMANHO_DA_PREVIA } from "models/cliente.js";

const CADASTRO = "/cadastro";
const ENTRAR = "/entrar";
const PAINEL = "/app";
const VIDEO_DOS_GATOS = "/assets/gatos-faixa-verde";
const NUMERO_DE_VIDEOS = 6;

function contar(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

// Toda Elegibilidade mostrada vem com o motivo e a fonte (GLOSSARY.md).
function Elegibilidade({ decisao }) {
  return (
    <p className="motivo">
      {decisao.motivo} Fonte:{" "}
      {decisao.fonte.link ? (
        <a href={decisao.fonte.link} target="_blank" rel="noopener noreferrer">
          {decisao.fonte.nome}
        </a>
      ) : (
        decisao.fonte.nome
      )}
    </p>
  );
}

function Oportunidade({ oportunidade }) {
  const { encaixe, elegibilidade } = oportunidade;

  return (
    <li className="ed">
      <b>{oportunidade.titulo}</b>
      <span className="m">
        {oportunidade.orgao} · {oportunidade.valor} · {oportunidade.prazo}
      </span>
      <div className="tags">
        <span className={`tag ${encaixe.classe}`}>
          Encaixe {encaixe.nota}/100
        </span>
        <span
          className={`tag ${elegibilidade.status === "aberto" ? "t-ok" : "t-y"}`}
        >
          {elegibilidade.texto}
        </span>
      </div>
      <Elegibilidade decisao={elegibilidade} />
    </li>
  );
}

function Convite({ previa, logado }) {
  const titulo =
    previa.total > previa.oportunidades.length
      ? `Veja as ${previa.total} oportunidades no painel`
      : "Acompanhe a empresa no painel";

  return (
    <div className="convite">
      <b>{titulo}</b>
      <p>
        No painel ficam a lista completa, o funil, as certidões automáticas e o
        checklist de documentos de cada edital.
      </p>
      {logado ? (
        <div className="acoes">
          <a className="btn b1" href={PAINEL}>
            Ir para o painel
          </a>
        </div>
      ) : (
        <div className="acoes">
          <a className="btn b1" href={CADASTRO}>
            Criar conta grátis
          </a>
          <a className="btn b3" href={ENTRAR}>
            Entrar
          </a>
        </div>
      )}
    </div>
  );
}

function ResultadoDaConsulta({ previa, logado }) {
  return (
    <div className="res on" aria-label="Resultado da consulta">
      <div className="emp">
        <div>
          <b>{previa.empresa.nome}</b>
          <br />
          <span>{previa.empresa.atividade}</span>
        </div>
      </div>
      {previa.aviso && (
        <div className="alert a-limit on" role="alert">
          {previa.aviso}
        </div>
      )}
      {previa.estado === "sem_editais" ? (
        <p className="vazio">{previa.mensagem}</p>
      ) : (
        <>
          <p className="eyebrow">
            {contar(
              previa.total,
              "oportunidade aberta",
              "oportunidades abertas",
            )}{" "}
            para esta empresa
            {previa.total > previa.oportunidades.length &&
              `, as ${previa.oportunidades.length} que mais combinam:`}
          </p>
          <ul className="previa" aria-label="Oportunidades">
            {previa.oportunidades.map((oportunidade) => (
              <Oportunidade key={oportunidade.id} oportunidade={oportunidade} />
            ))}
          </ul>
        </>
      )}
      <Convite previa={previa} logado={logado} />
    </div>
  );
}

function nadaAObservar() {
  return () => {};
}

// false no servidor e até a página hidratar: antes disso, buscar
// mandaria o formulário sem o JavaScript da consulta.
function useHidratada() {
  return useSyncExternalStore(
    nadaAObservar,
    () => true,
    () => false,
  );
}

function ConsultaGratuita({ cnpj, consulta, logado, onCnpj, onBuscar }) {
  const hidratada = useHidratada();
  const carregando = consulta?.estado === "carregando";

  return (
    <section className="tool" aria-label="Consulta por CNPJ" aria-live="polite">
      <span className="tape" aria-hidden="true"></span>
      <h2>Veja as oportunidades do seu CNPJ</h2>
      <p className="sub">
        Digite o CNPJ, numérico ou alfanumérico, e veja na hora até{" "}
        {TAMANHO_DA_PREVIA} oportunidades abertas que combinam com a empresa.
      </p>
      <form className="cnpj" noValidate onSubmit={onBuscar}>
        <input
          id="iCnpj"
          name="cnpj"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="00.000.000/0001-00"
          aria-label="CNPJ da empresa"
          maxLength={18}
          value={cnpj}
          onChange={(evento) => onCnpj(formatarCnpj(evento.target.value))}
        />
        <button
          className="btn b1"
          type="submit"
          disabled={!hidratada || carregando}
        >
          Ver oportunidades
        </button>
      </form>
      <p className="free">Grátis e sem cadastro</p>
      {carregando && (
        <p className="sub">Consultando a empresa e os editais...</p>
      )}
      {consulta?.mensagem && !consulta.empresa && (
        <div className="alert a-err on" role="alert">
          {consulta.mensagem}
        </div>
      )}
      {consulta?.empresa && (
        <ResultadoDaConsulta previa={consulta} logado={logado} />
      )}
    </section>
  );
}

function FaixaDeGatos() {
  const faixa = useRef(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const elemento = faixa.current;

    function aoRolar() {
      if (window.scrollY <= 8) return;

      elemento.classList.add("on");
      for (const video of elemento.querySelectorAll("video")) {
        video.play()?.catch(() => {});
      }
      window.removeEventListener("scroll", aoRolar);
    }

    window.addEventListener("scroll", aoRolar, { passive: true });
    aoRolar();
    return () => window.removeEventListener("scroll", aoRolar);
  }, []);

  return (
    <div className="faixa" aria-hidden="true" ref={faixa}>
      <div className="faixa-trilho">
        {Array.from({ length: NUMERO_DE_VIDEOS }, (_, indice) => (
          <video
            key={indice}
            poster={`${VIDEO_DOS_GATOS}.png`}
            muted
            loop
            playsInline
            preload="auto"
          >
            <source src={`${VIDEO_DOS_GATOS}.webm`} type="video/webm" />
            <source src={`${VIDEO_DOS_GATOS}.mp4`} type="video/mp4" />
          </video>
        ))}
      </div>
    </div>
  );
}

function ComoFunciona() {
  return (
    <section className="s" id="como">
      <div className="wrap">
        <p className="eyebrow">como funciona</p>
        <h2>
          Do CNPJ à proposta, <em>sem planilha.</em>
        </h2>
        <p className="lead">
          O Shoyu lê os editais publicados no PNCP e mostra só o que combina com
          a sua empresa.
        </p>
        <div className="steps">
          <div className="step">
            <span className="num">1</span>
            <h3>Digite o CNPJ</h3>O Shoyu confere a empresa na Receita Federal e
            entende o ramo pela atividade (CNAE).
          </div>
          <div className="step">
            <span className="num">2</span>
            <h3>Veja as oportunidades</h3>
            Os editais abertos que combinam com a empresa, com a nota de encaixe
            e se ainda dá para mandar proposta.
          </div>
          <div className="step">
            <span className="num">3</span>
            <h3>Acompanhe no painel</h3>
            Com a conta grátis, o funil, as certidões e os documentos da empresa
            ficam no mesmo lugar.
          </div>
        </div>
      </div>
    </section>
  );
}

function Recursos() {
  return (
    <section className="s blue" id="recursos">
      <div className="wrap" style={{ position: "relative" }}>
        <p className="eyebrow" style={{ color: "#DCE3FA" }}>
          o que o Shoyu faz
        </p>
        <h2>
          Um departamento de licitação <em>no seu bolso.</em>
        </h2>
        <p className="lead">
          Muita empresa perde contrato por falta de organização, não por falta
          de produto. O Shoyu cuida disso.
        </p>
        <div className="feat">
          <div className="f">
            <span className="k">01 · encontra</span>
            <h3>Os editais certos</h3>
            <p>Busca todo dia no PNCP e cruza com o ramo do seu CNPJ.</p>
          </div>
          <div className="f">
            <span className="k">02 · explica</span>
            <h3>Em linguagem simples</h3>
            <p>O que compram, quanto, até quando e onde. Sem juridiquês.</p>
          </div>
          <div className="f">
            <span className="k">03 · confere</span>
            <h3>Se ainda dá para participar</h3>
            <p>
              Mostra se o edital aceita proposta nova, sempre com a fonte e o
              motivo.
            </p>
          </div>
          <div className="f">
            <span className="k">04 · organiza</span>
            <h3>Prazos e documentos</h3>
            <p>
              Funil de oportunidades, checklist de documentos e certidões
              consultadas automaticamente.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function PerguntasFrequentes() {
  return (
    <section className="s" id="perguntas" style={{ paddingTop: 0 }}>
      <div className="wrap" style={{ maxWidth: 820 }}>
        <div className="center">
          <p className="eyebrow">dúvidas</p>
          <h2>Perguntas frequentes</h2>
        </div>
        <details>
          <summary>A consulta é grátis?</summary>
          <p>
            Sim. Aqui você vê até {TAMANHO_DA_PREVIA} oportunidades do CNPJ.
            Para ver todas e acompanhar a empresa, crie a conta grátis e entre
            no painel.
          </p>
        </details>
        <details>
          <summary>De onde vêm os editais?</summary>
          <p>
            Do PNCP, o Portal Nacional de Contratações Públicas, cruzados com o
            ramo (CNAE) do seu CNPJ.
          </p>
        </details>
        <details>
          <summary>Como o Shoyu sabe se ainda dá para mandar proposta?</summary>
          <p>
            Confere o prazo e a situação do edital no PNCP e, quando consegue, a
            fase na plataforma onde a proposta é enviada. Cada decisão vem com a
            fonte e o motivo.
          </p>
        </details>
        <details>
          <summary>Preciso instalar alguma coisa?</summary>
          <p>
            Não. O Shoyu funciona no navegador, no computador ou no celular.
          </p>
        </details>
        <details>
          <summary>O que o Shoyu faz com o meu CNPJ?</summary>
          <p>
            Usa os dados públicos da Receita Federal para identificar o ramo da
            empresa e buscar os editais que combinam com ela.
          </p>
        </details>
      </div>
    </section>
  );
}

function AcoesDoCabecalho({ logado }) {
  if (logado) {
    return (
      <a className="btn b1" href={PAINEL}>
        Ir para o painel
      </a>
    );
  }

  return (
    <>
      <a className="btn b3" href={ENTRAR}>
        Entrar
      </a>
      <a className="btn b1" href={CADASTRO}>
        Criar conta grátis
      </a>
    </>
  );
}

// A Home pública (/). A consulta é de verdade (models/cliente.js):
// quem chama passa o CNPJ digitado, o estado da consulta e o que fazer ao
// digitar e ao buscar.
export default function Landing({ logado, cnpj, consulta, onCnpj, onBuscar }) {
  return (
    <>
      <header>
        <div className="wrap">
          <Logo />
          <nav>
            <a href="#como">Como funciona</a>
            <a href="#recursos">O que faz</a>
            <a href="#perguntas">Dúvidas</a>
          </nav>
          <AcoesDoCabecalho logado={logado} />
        </div>
      </header>
      <section className="hero" id="consulta">
        <div className="wrap">
          <div>
            <h1>
              Sua empresa sempre pronta para vender <em>ao governo.</em>
            </h1>
            <p className="lead">
              O Shoyu acha os editais do seu ramo, explica em linguagem simples
              e mostra se ainda dá para mandar proposta.
            </p>
            <div className="trust">
              <span>Sem sistema para aprender</span>
              <span>Feito para qualquer empresa</span>
              <span>Editais do PNCP todo dia</span>
            </div>
          </div>
          <ConsultaGratuita
            cnpj={cnpj}
            consulta={consulta}
            logado={logado}
            onCnpj={onCnpj}
            onBuscar={onBuscar}
          />
        </div>
      </section>

      <FaixaDeGatos />
      <ComoFunciona />
      <Recursos />
      <PerguntasFrequentes />

      <section className="s cta">
        <div className="wrap center">
          <h2>
            O governo compra todo dia. <em>Sua empresa está pronta?</em>
          </h2>
          <p className="lead" style={{ color: "var(--limao2)" }}>
            Digite o CNPJ e veja agora.
          </p>
          <a className="btn b1" href="#consulta">
            Ver oportunidades do meu CNPJ
          </a>
        </div>
      </section>
      <footer>
        <div className="wrap">
          <img src="/assets/nome.svg" alt="Shoyu" />
          <span>© Shoyu</span>
          <a href="/termos">Termos de Uso</a>
        </div>
      </footer>
    </>
  );
}
