import { useEffect, useRef, useState } from "react";
import { formatarCnpj, somenteDigitos } from "models/prototipo/campos.js";
import { temaDaResposta } from "models/prototipo/painel.js";

const sugestoes = [
  {
    titulo: "Editais de hoje",
    pergunta: "Quais editais abriram hoje para mim?",
  },
  {
    titulo: "Estou apta?",
    pergunta: "Minha empresa está apta para participar?",
  },
  { titulo: "Certidões", pergunta: "Quais certidões vencem este mês?" },
];

function LinkDosEditais() {
  return (
    <a href="#editais" style={{ color: "var(--azul7)" }}>
      Ver editais →
    </a>
  );
}

const respostas = {
  empresa: (
    <>
      Pronto! Encontrei <b>6 editais</b> do seu ramo, 3 abertos hoje. Em 4 você
      já está apta. <LinkDosEditais />
    </>
  ),
  certidoes: (
    <>
      A <b>Certidão Estadual (SP)</b> está vencida e a <b>CND Federal</b> vence
      em 13 dias. Quer que eu te lembre amanhã no WhatsApp?{" "}
      <a href="#documentos" style={{ color: "var(--azul7)" }}>
        Ver documentos →
      </a>
    </>
  ),
  aptidao: (
    <>
      Em <mark>4 de 6</mark> editais, sim. Nos outros 2 falta documento: veja o
      que falta em cada um. <LinkDosEditais />
    </>
  ),
  editais: (
    <>
      Hoje abriram <b>3 editais</b> do seu ramo. O que vale mais a pena:{" "}
      <b>Material de escritório</b>, R$ 48 mil, até 28/11, chance alta.{" "}
      <LinkDosEditais />
    </>
  ),
};

export default function Inicio({
  empresaConfirmada,
  confirmarEmpresa,
  avisar,
}) {
  const [cnpj, setCnpj] = useState("");
  const [empresaEncontrada, setEmpresaEncontrada] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [conversa, setConversa] = useState([]);
  const campoMensagem = useRef(null);
  const ultimaMensagem = useRef(null);
  const respostasPendentes = useRef(new Set());

  useEffect(() => {
    const pendentes = respostasPendentes.current;
    return () => pendentes.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    ultimaMensagem.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [conversa]);

  function buscarEmpresa(evento) {
    evento.preventDefault();
    if (somenteDigitos(cnpj).length !== 14) {
      avisar("O CNPJ tem 14 números. Confira e tente de novo.");
      return;
    }
    setEmpresaEncontrada(true);
  }

  function receberResposta(tema) {
    setConversa((atual) => [...atual, { autor: "bot", tema }]);
  }

  function confirmar() {
    setEmpresaEncontrada(false);
    confirmarEmpresa();
    receberResposta("empresa");
  }

  function enviar() {
    const texto = mensagem.trim();
    if (!texto) return;
    setConversa((atual) => [...atual, { autor: "me", texto }]);
    setMensagem("");
    const pendentes = respostasPendentes.current;
    const timer = setTimeout(() => {
      pendentes.delete(timer);
      receberResposta(temaDaResposta(texto));
    }, 500);
    pendentes.add(timer);
  }

  return (
    <div className="home">
      <h2 className="hello">
        Olá, Renan, <em>como vai?</em>
      </h2>
      <p className="sub" id="homeSub">
        {empresaConfirmada ? (
          <>
            Empresa Exemplo Comércio Ltda · <mark>6 editais</mark> compatíveis
            hoje.
          </>
        ) : (
          "Comece pelo CNPJ da sua empresa. A Shoyu acha os editais do seu ramo."
        )}
      </p>
      <div className="box">
        {!empresaConfirmada && (
          <form className="cnpj" id="fCnpj" onSubmit={buscarEmpresa}>
            <label htmlFor="iCnpj">CNPJ</label>
            <input
              id="iCnpj"
              inputMode="numeric"
              placeholder="00.000.000/0001-00"
              autoComplete="off"
              value={cnpj}
              onChange={(evento) => setCnpj(formatarCnpj(evento.target.value))}
            />
            <button className="btn b1">Buscar empresa</button>
          </form>
        )}
        <div className={empresaEncontrada ? "empresa on" : "empresa"} id="emp">
          <div style={{ flex: 1 }}>
            <div className="t">Empresa Exemplo Comércio Ltda</div>
            <div className="m">
              CNAE 4761-0/03 · papelaria e material de escritório · Ativa ·
              Campinas/SP
            </div>
          </div>
          <button className="btn b2" onClick={confirmar}>
            É essa
          </button>
        </div>
        <div className="composer">
          <textarea
            id="iMsg"
            aria-label="Pergunte à Shoyu"
            placeholder="Pergunte à Shoyu: quais editais valem a pena esta semana?"
            ref={campoMensagem}
            value={mensagem}
            onChange={(evento) => setMensagem(evento.target.value)}
            onKeyDown={(evento) => {
              if (
                evento.key === "Enter" &&
                !evento.shiftKey &&
                !evento.nativeEvent.isComposing
              ) {
                evento.preventDefault();
                enviar();
              }
            }}
          />
          <div className="row">
            {sugestoes.map(({ titulo, pergunta }) => (
              <button
                className="chip"
                key={titulo}
                onClick={() => {
                  setMensagem(pergunta);
                  campoMensagem.current.focus();
                }}
              >
                {titulo}
              </button>
            ))}
            <button className="btn b1 send" onClick={enviar}>
              Enviar
            </button>
          </div>
        </div>
        <p className="hint">
          A Shoyu também conversa com você pelo WhatsApp. Tudo o que acontece lá
          aparece aqui.
        </p>
      </div>
      <div className="thread" id="thread" role="log">
        {conversa.map(({ autor, texto, tema }, indice) => (
          <div
            className={`msg ${autor}`}
            key={indice}
            ref={indice === conversa.length - 1 ? ultimaMensagem : undefined}
          >
            {texto ?? respostas[tema]}
          </div>
        ))}
      </div>
    </div>
  );
}
