import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Logo from "./Logo.js";
import { formatarCnpj, formatarTelefone } from "models/prototipo/campos.js";
import { VAGAS_DE_FUNDADOR } from "models/prototipo/consulta.js";

const CADASTRO = "/prototipo/cadastro";
const ATIVOS = VAGAS_DE_FUNDADOR.ocupadas;
const TOTAL_DE_VAGAS = VAGAS_DE_FUNDADOR.total;
const VAGAS_RESTANTES = TOTAL_DE_VAGAS - ATIVOS;
const DURACAO_CONTAGEM = 1400;
const VIDEO_DOS_GATOS = "/prototipo/assets/gatos-faixa-verde";
const NUMERO_DE_VIDEOS = 6;

const CLASSE_DA_CHANCE = {
  alta: "t-ok",
  média: "t-y",
  "sem histórico": "t-n",
};

function EditalDaConsulta({ edital }) {
  return (
    <div className="ed">
      <b>{edital.titulo}</b>
      <span className="m">
        {edital.orgao} · {edital.valor} · até {edital.prazo}
      </span>
      <div className="tags">
        <span className={`tag ${edital.apta ? "t-ok" : "t-n"}`}>
          {edital.apta ? "você está apta" : "falta documento"}
        </span>
        <span className={`tag ${CLASSE_DA_CHANCE[edital.chance]}`}>
          chance: {edital.chance}
        </span>
      </div>
    </div>
  );
}

function FormularioDeContato({ onSolicitarContato }) {
  return (
    <form
      className="lead-form"
      id="fLead"
      noValidate
      onSubmit={onSolicitarContato}
    >
      <b style={{ fontFamily: "var(--fd)", fontSize: 18 }}>
        Receba todos no WhatsApp
      </b>
      <div className="two">
        <input
          type="text"
          id="lNome"
          placeholder="Seu nome"
          aria-label="Seu nome"
          autoComplete="name"
        />
        <input
          type="tel"
          id="lCel"
          placeholder="WhatsApp com DDD"
          aria-label="WhatsApp com DDD"
          inputMode="tel"
          autoComplete="tel"
          onChange={(evento) => {
            const campo = evento.currentTarget;
            campo.value = formatarTelefone(campo.value);
          }}
        />
      </div>
      <input
        type="email"
        id="lMail"
        placeholder="E-mail"
        aria-label="E-mail"
        autoComplete="email"
      />
      <label className="chk">
        <input type="checkbox" id="lOk" />
        <span>
          Aceito receber os editais e concordo com a{" "}
          <a href="#">Política de privacidade</a> (LGPD).
        </span>
      </label>
      <button className="btn b1" type="submit">
        Quero receber
      </button>
    </form>
  );
}

function ResultadoDaConsulta({ consulta, contato, onSolicitarContato }) {
  const editaisVisiveis = consulta.editais.slice(0, 3);
  const editaisBloqueados = consulta.editais.slice(3);
  const contatoConfirmado = contato && !contato.erro;

  return (
    <div className="res on" id="res">
      <div className="emp">
        <div>
          <b id="empNome">{consulta.empresa.nome}</b>
          <br />
          <span id="empMeta">{consulta.empresa.atividade}</span>
        </div>
        <span className="tag t-ok">ativa</span>
      </div>
      <p className="eyebrow" id="resCount">
        encontramos {consulta.editais.length} editais abertos no seu ramo
      </p>
      <div id="resList">
        {editaisVisiveis.map((edital) => (
          <EditalDaConsulta key={edital.titulo} edital={edital} />
        ))}
      </div>
      <div className="locked" id="resLocked">
        {editaisBloqueados.map((edital) => (
          <EditalDaConsulta key={edital.titulo} edital={edital} />
        ))}
        <div className="lockbox">
          <div>
            +{editaisBloqueados.length} editais · receba todos no WhatsApp
          </div>
        </div>
      </div>
      {!contatoConfirmado && (
        <FormularioDeContato onSolicitarContato={onSolicitarContato} />
      )}
      {contato && (
        <div className={`alert ${contato.erro ? "a-err" : "a-ok"} on`} id="aOk">
          {contato.erro || (
            <>
              Pronto! Em instantes a Shoyu te chama no WhatsApp com todos os
              editais. <Link href={CADASTRO}>Criar conta completa →</Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ConsultaGratuita({
  consulta,
  contato,
  onBuscarEditais,
  onSolicitarContato,
}) {
  return (
    <div className="tool" aria-live="polite">
      <span className="tape" aria-hidden="true"></span>
      <h2>Veja os editais do seu CNPJ</h2>
      <p className="sub">
        Coloque seu CNPJ e veja agora o que o governo está comprando no seu
        ramo.
      </p>
      <form className="cnpj" id="fCnpj" noValidate onSubmit={onBuscarEditais}>
        <input
          id="iCnpj"
          inputMode="numeric"
          autoComplete="off"
          placeholder="00.000.000/0001-00"
          aria-label="CNPJ da empresa"
          onChange={(evento) => {
            const campo = evento.currentTarget;
            campo.value = formatarCnpj(campo.value);
          }}
        />
        <button className="btn b1" type="submit">
          Ver editais
        </button>
      </form>
      <p className="free">Grátis · 1 consulta por CNPJ por mês</p>
      {consulta?.tipo === "invalido" && (
        <div className="alert a-err on" id="aErr">
          Esse CNPJ não parece válido. Confira os 14 números.
        </div>
      )}
      {consulta?.tipo === "limite" && (
        <div className="alert a-limit on" id="aLimit">
          Esse CNPJ já usou a consulta grátis deste mês. A próxima fica liberada
          em <b>{consulta.proximaConsulta}</b>.
          <br />
          <Link href={CADASTRO}>Crie sua conta</Link> para receber os editais
          todo dia no WhatsApp.
        </div>
      )}
      {consulta?.tipo === "resultado" && (
        <ResultadoDaConsulta
          consulta={consulta}
          contato={contato}
          onSolicitarContato={onSolicitarContato}
        />
      )}
    </div>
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
      <div className="wrap split">
        <div>
          <p className="eyebrow">como funciona</p>
          <h2>
            Tudo pelo <em>seu WhatsApp.</em>
          </h2>
          <p className="lead">
            Todos nós trabalhamos pelo WhatsApp todo dia, e a Shoyu também
            trabalha por lá.
          </p>
          <div className="steps" style={{ gridTemplateColumns: "1fr" }}>
            <div className="step">
              <span className="num">1</span>
              <h3>Manda seu CNPJ</h3>A Shoyu confirma a empresa e entende seu
              ramo.
            </div>
            <div className="step">
              <span className="num">2</span>
              <h3>Recebe os editais certos</h3>
              Todo dia, com o que compram, quanto, até quando e onde.
            </div>
            <div className="step">
              <span className="num">3</span>
              <h3>Escolhe e participa</h3>
              &quot;Quero participar&quot; ou &quot;Não me interessa&quot;. A
              Shoyu organiza o resto.
            </div>
          </div>
        </div>
        <div className="chat" aria-label="Exemplo de conversa no WhatsApp">
          <div className="bub me">12.345.678/0001-90</div>
          <div className="bub">
            Achei! <b>Empresa Exemplo Comércio Ltda</b>, papelaria em
            Campinas/SP. É essa?
          </div>
          <div className="bub me">É essa</div>
          <div className="bub">
            <b>Edital novo para você</b>
            <br />
            Material de escritório · Prefeitura (exemplo)
            <br />
            R$ 48 mil · até 28/11 · você está apta ✓
            <div className="bts">
              <span>Quero participar</span>
              <span>Não me interessa</span>
            </div>
          </div>
          <div className="bub">
            ⚠️ Sua CND Federal vence em 13 dias. Quer o link para renovar?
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
          o que a Shoyu faz
        </p>
        <h2>
          Um departamento de licitação <em>no seu bolso.</em>
        </h2>
        <p className="lead">
          Muita empresa perde contrato por falta de organização, não por falta
          de produto. A Shoyu cuida disso.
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
            <span className="k">03 · avalia</span>
            <h3>Se vale a pena</h3>
            <p>
              Mostra se você está apta e a chance de vencer. Sem histórico, diz
              &quot;sem histórico&quot;.
            </p>
          </div>
          <div className="f">
            <span className="k">04 · organiza</span>
            <h3>Prazos e certidões</h3>
            <p>
              Funil de oportunidades, checklist de documentos e alerta de
              certidão vencendo.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Planos({ barra, contagem, contagemIniciada }) {
  return (
    <section className="s" id="planos">
      <div className="wrap">
        <div className="center">
          <p className="eyebrow">planos</p>
          <h2>
            Comece grátis. <em>Cresça quando ganhar.</em>
          </h2>
          <p className="lead">
            Preço de fundador para os primeiros 300 usuários. Depois disso, o
            preço muda.
          </p>
        </div>
        <div className="vagas" aria-live="polite">
          <div className="vtop">
            <span>
              <b className="cnt" data-k="ocupadas">
                {Math.round(ATIVOS * contagem)}
              </b>
              {" de "}
              <b>{TOTAL_DE_VAGAS}</b> vagas de fundador preenchidas
            </span>
            <span className="restam">
              {"restam "}
              <b className="cnt" data-k="restam">
                {Math.round(VAGAS_RESTANTES * contagem)}
              </b>
            </span>
          </div>
          <div
            className="bar"
            role="progressbar"
            aria-label="Vagas de fundador preenchidas"
            aria-valuemin={0}
            aria-valuemax={TOTAL_DE_VAGAS}
            aria-valuenow={contagemIniciada ? ATIVOS : 0}
            id="bar"
            ref={barra}
          >
            <i
              style={{
                width: contagemIniciada
                  ? `${(ATIVOS / TOTAL_DE_VAGAS) * 100}%`
                  : "0%",
              }}
            />
          </div>
        </div>
        <div className="plans">
          <div className="plan">
            <h3>Grátis</h3>
            <div className="price">Grátis</div>
            <span className="note">para conhecer</span>
            <ul>
              <li>1 consulta por CNPJ por mês</li>
              <li>Lista dos editais do seu ramo</li>
              <li>Resumo em linguagem simples</li>
            </ul>
            <a className="btn b3" href="#consulta">
              Consultar meu CNPJ
            </a>
          </div>
          <div className="plan hl">
            <span className="ribbon">mais escolhido</span>
            <h3>Essencial</h3>
            <div className="price pf">Preço de fundador</div>
            <span className="note">até os 300 primeiros usuários</span>
            <ul>
              <li>Editais todo dia no WhatsApp</li>
              <li>Apta ou não, edital por edital</li>
              <li>Funil de oportunidades</li>
              <li>Alerta de certidão vencendo</li>
            </ul>
            <Link className="btn b1" href={CADASTRO}>
              Garantir minha vaga
            </Link>
          </div>
          <div className="plan">
            <h3>Pro</h3>
            <div className="price pf">Preço de fundador</div>
            <span className="note">até os 300 primeiros usuários</span>
            <ul>
              <li>Tudo do Essencial</li>
              <li>Chance de vencer por histórico</li>
              <li>Mais de um CNPJ</li>
              <li>Suporte da equipe Shoyu</li>
            </ul>
            <Link className="btn b2" href={CADASTRO}>
              Garantir minha vaga
            </Link>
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
          <p className="lead"></p>
        </div>
        <details>
          <summary>O que é o preço de fundador?</summary>
          <p>
            É um preço especial para os primeiros 300 usuários, mantido enquanto
            a assinatura estiver ativa. Quando as vagas acabarem, novos clientes
            pagam o preço normal.
          </p>
        </details>
        <details>
          <summary>Por que só uma consulta grátis por mês?</summary>
          <p>
            A consulta grátis é para você conhecer a Shoyu. Cada CNPJ pode
            consultar uma vez por mês; no plano pago, os editais chegam todo dia
            no WhatsApp.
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
          <summary>Preciso instalar alguma coisa?</summary>
          <p>
            Não. Tudo funciona pelo seu WhatsApp. Se quiser, o painel no
            navegador mostra o funil e os documentos.
          </p>
        </details>
        <details>
          <summary>O que vocês fazem com o meu CNPJ e meus dados?</summary>
          <p>
            Usamos para buscar os editais e controlar a consulta grátis do mês.
            Seus dados de contato só são usados com o seu consentimento, de
            acordo com a LGPD.
          </p>
        </details>
      </div>
    </section>
  );
}

export default function Landing({
  consulta,
  contato,
  onBuscarEditais,
  onSolicitarContato,
}) {
  const social = useRef(null);
  const barra = useRef(null);
  const [contagem, setContagem] = useState(0);
  const [contagemIniciada, setContagemIniciada] = useState(false);

  useEffect(() => {
    let quadro;
    let observador;

    function animarContagem() {
      setContagemIniciada(true);
      const inicio = performance.now();

      function atualizar(agora) {
        const progresso = Math.min(1, (agora - inicio) / DURACAO_CONTAGEM);
        setContagem(1 - (1 - progresso) ** 3);
        if (progresso < 1) quadro = requestAnimationFrame(atualizar);
      }

      quadro = requestAnimationFrame(atualizar);
    }

    if ("IntersectionObserver" in window) {
      observador = new IntersectionObserver(
        (entradas) => {
          if (!entradas.some((entrada) => entrada.isIntersecting)) return;
          observador.disconnect();
          animarContagem();
        },
        { threshold: 0.3 },
      );
      observador.observe(social.current);
      observador.observe(barra.current);
    } else {
      animarContagem();
    }

    return () => {
      observador?.disconnect();
      cancelAnimationFrame(quadro);
    };
  }, []);

  return (
    <>
      <div className="draft">rascunho · dados de exemplo</div>
      <header>
        <div className="wrap">
          <Logo />
          <nav>
            <a href="#como">Como funciona</a>
            <a href="#recursos">O que faz</a>
            <a href="#planos">Planos</a>
            <a href="#perguntas">Dúvidas</a>
          </nav>
          <Link className="btn b3" href="/prototipo/entrar">
            Entrar
          </Link>
          <a className="btn b1" href="#consulta">
            Testar grátis
          </a>
        </div>
      </header>
      <section className="hero" id="consulta">
        <div className="wrap">
          <div>
            <h1>
              Sua empresa sempre pronta para vender <em>ao governo.</em>
            </h1>
            <p className="lead">
              A Shoyu acha editais do seu ramo, explica em linguagem simples,
              diz se vale a pena e avisa tudo pelo <mark>WhatsApp</mark>.
            </p>
            <div className="trust">
              <span>Sem sistema para aprender</span>
              <span>Feita para qualquer empresa</span>
              <span>Alerta de certidão vencendo</span>
            </div>
            <div className="social" id="social" ref={social}>
              <b className="cnt" data-k="ocupadas">
                {Math.round(ATIVOS * contagem)}
              </b>
              {" empresas já usam a Shoyu · "}
              <a href="#planos">vagas de fundador</a>
            </div>
          </div>
          <ConsultaGratuita
            consulta={consulta}
            contato={contato}
            onBuscarEditais={onBuscarEditais}
            onSolicitarContato={onSolicitarContato}
          />
        </div>
      </section>

      <FaixaDeGatos />
      <ComoFunciona />
      <Recursos />
      <Planos
        barra={barra}
        contagem={contagem}
        contagemIniciada={contagemIniciada}
      />
      <PerguntasFrequentes />

      <section className="s cta">
        <div className="wrap center">
          <h2>
            O governo compra todo dia. <em>Sua empresa está pronta?</em>
          </h2>
          <p className="lead" style={{ color: "var(--limao2)" }}>
            Coloque o CNPJ e veja agora.
          </p>
          <a className="btn b1" href="#consulta">
            Ver editais do meu CNPJ
          </a>
        </div>
      </section>
      <footer>
        <div className="wrap">
          <img src="/prototipo/assets/nome.svg" alt="Shoyu" />
          <span>
            © Shoyu · <a href="#">Termos</a> · <a href="#">Privacidade</a>
          </span>
        </div>
      </footer>
    </>
  );
}
