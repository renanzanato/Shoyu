import { useEffect, useRef, useState } from "react";
import { formatarCnpj } from "models/prototipo/campos.js";
import { buscarEmpresa } from "models/prototipo/api.js";
import {
  NOTA_ALTA,
  descricaoDaEmpresa,
  nomeDaEmpresa,
  primeiroNome,
  temaDaResposta,
} from "models/prototipo/painel.js";

const sugestoes = [
  {
    titulo: "Editais que valem a pena",
    pergunta: "Quais editais valem mais a pena para mim?",
  },
  {
    titulo: "Estou apta?",
    pergunta: "Minha empresa está apta para participar?",
  },
  { titulo: "Certidões", pergunta: "Como estão as minhas certidões?" },
];

const LINK = { color: "var(--azul7)" };

function plural(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

// As respostas do chat, montadas na hora com os dados do painel. Por
// enquanto o chat só reconhece o assunto da pergunta (temaDaResposta).
function Resposta({ tema, contexto }) {
  const { editais, cartoes, documentos } = contexto;

  if (editais.estado === "carregando" || editais.estado === "parado") {
    return <>Um instante: estou procurando os editais do seu ramo…</>;
  }

  if (editais.estado === "erro") {
    return (
      <>
        A consulta dos editais está com problema agora. Tente de novo em alguns
        minutos.
      </>
    );
  }

  if (tema === "empresa") {
    const fortes = cartoes.filter(({ nota }) => nota >= NOTA_ALTA).length;
    return cartoes.length ? (
      <>
        Pronto! Encontrei{" "}
        <b>{plural(cartoes.length, "edital aberto", "editais abertos")}</b> para
        a sua empresa
        {fortes ? <>, e {plural(fortes, "combina", "combinam")} muito</> : null}
        .{" "}
        <a href="#editais" style={LINK}>
          Ver editais →
        </a>
      </>
    ) : (
      <>
        Por enquanto nenhum edital aberto combina com a sua empresa. Novos
        editais chegam todo dia, e eu te aviso.
      </>
    );
  }

  if (tema === "certidoes") {
    if (!documentos) return <>Ainda estou carregando os seus documentos.</>;
    const vencidas = documentos.filter(
      ({ situacao }) => situacao === "vencida",
    );
    const vencendo = documentos.filter(
      ({ situacao }) => situacao === "vence_em_breve",
    );
    const faltando = documentos.filter(
      ({ situacao }) => situacao === "faltando",
    );
    return (
      <>
        {vencidas.length > 0 && (
          <>
            Vencidas: <b>{vencidas.map(({ nome }) => nome).join(", ")}</b>.{" "}
          </>
        )}
        {vencendo.length > 0 && (
          <>
            Vencem em breve:{" "}
            <b>{vencendo.map(({ nome }) => nome).join(", ")}</b>.{" "}
          </>
        )}
        {faltando.length > 0 && (
          <>
            {plural(
              faltando.length,
              "documento ainda falta",
              "documentos ainda faltam",
            )}
            .{" "}
          </>
        )}
        {vencidas.length + vencendo.length + faltando.length === 0 &&
          "Todos os documentos estão em dia. "}
        <a href="#documentos" style={LINK}>
          Ver documentos →
        </a>
      </>
    );
  }

  if (tema === "aptidao") {
    const lidos = cartoes.filter(({ pendencias }) => pendencias);
    const prontos = lidos.filter(({ pendencias }) => pendencias.faltam === 0);
    if (lidos.length === 0) {
      return (
        <>
          Ainda não li os documentos que esses editais pedem. Abra um edital e
          toque em "ver o que falta" que eu confiro para você.{" "}
          <a href="#editais" style={LINK}>
            Ver editais →
          </a>
        </>
      );
    }
    return (
      <>
        Dos {plural(lidos.length, "edital que já li", "editais que já li")},
        você está com os documentos em dia em <mark>{prontos.length}</mark>. Nos
        outros, veja o que falta em cada um.{" "}
        <a href="#editais" style={LINK}>
          Ver editais →
        </a>
      </>
    );
  }

  const melhor = cartoes[0];
  return melhor ? (
    <>
      O que mais combina com você agora: <b>{melhor.titulo}</b>, {melhor.valor},
      propostas até {melhor.prazo}, encaixe {melhor.nota}/100.{" "}
      <a href="#editais" style={LINK}>
        Ver editais →
      </a>
    </>
  ) : (
    <>Nenhum edital aberto combina com a sua empresa agora.</>
  );
}

function mensagemDeErro(erro) {
  if (erro?.status === 400)
    return erro.message || "Esse CNPJ não parece válido.";
  if (erro?.status === 404) return "Não achamos esse CNPJ na Receita Federal.";
  return "Não deu para consultar agora. Tente de novo em alguns minutos.";
}

export default function Inicio({
  usuario,
  empresa,
  aviso,
  confirmarEmpresa,
  cartoes,
  editais,
  documentos,
  avisar,
}) {
  const [cnpj, setCnpj] = useState("");
  const [encontrada, setEncontrada] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [conversa, setConversa] = useState([]);
  const campoMensagem = useRef(null);
  const ultimaMensagem = useRef(null);
  const respostasPendentes = useRef(new Set());
  const nome = primeiroNome(usuario);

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

  async function procurarEmpresa(evento) {
    evento.preventDefault();
    if (cnpj.replace(/[^A-Za-z0-9]/g, "").length !== 14) {
      avisar("O CNPJ tem 14 caracteres. Confira e tente de novo.");
      return;
    }

    setBuscando(true);
    setEncontrada(null);
    try {
      setEncontrada(await buscarEmpresa(cnpj, { fetch }));
    } catch (erro) {
      avisar(mensagemDeErro(erro));
    } finally {
      setBuscando(false);
    }
  }

  async function confirmar() {
    setConfirmando(true);
    try {
      await confirmarEmpresa(encontrada.empresa.cnpj);
      setEncontrada(null);
      setCnpj("");
      setConversa((atual) => [...atual, { autor: "bot", tema: "empresa" }]);
    } catch (erro) {
      avisar(
        erro?.status === 401
          ? "Sua sessão acabou. Entre de novo."
          : "Não deu para guardar a empresa agora. Tente de novo.",
      );
    } finally {
      setConfirmando(false);
    }
  }

  function enviar() {
    const texto = mensagem.trim();
    if (!texto) return;
    setConversa((atual) => [...atual, { autor: "me", texto }]);
    setMensagem("");
    const pendentes = respostasPendentes.current;
    const timer = setTimeout(() => {
      pendentes.delete(timer);
      setConversa((atual) => [
        ...atual,
        { autor: "bot", tema: empresa ? temaDaResposta(texto) : "sem_empresa" },
      ]);
    }, 500);
    pendentes.add(timer);
  }

  const contexto = { editais, cartoes, documentos };

  return (
    <div className="home">
      <h2 className="hello">
        Olá{nome ? `, ${nome}` : ""}, <em>como vai?</em>
      </h2>
      <p className="sub" id="homeSub">
        {empresa ? (
          <>
            {nomeDaEmpresa(empresa)}
            {editais.estado === "pronto" && (
              <>
                {" · "}
                <mark>
                  {plural(
                    cartoes.length,
                    "edital compatível",
                    "editais compatíveis",
                  )}
                </mark>{" "}
                abertos agora.
              </>
            )}
          </>
        ) : (
          "Comece pelo CNPJ da sua empresa. A Shoyu acha os editais do seu ramo."
        )}
      </p>
      {aviso && (
        <p className="sub" role="alert" style={{ color: "var(--err)" }}>
          {aviso}
        </p>
      )}
      <div className="box">
        {!empresa && (
          <form className="cnpj" id="fCnpj" onSubmit={procurarEmpresa}>
            <label htmlFor="iCnpj">CNPJ</label>
            <input
              id="iCnpj"
              inputMode="numeric"
              placeholder="00.000.000/0001-00"
              autoComplete="off"
              value={cnpj}
              onChange={(evento) => setCnpj(formatarCnpj(evento.target.value))}
            />
            <button className="btn b1" disabled={buscando}>
              {buscando ? "Buscando…" : "Buscar empresa"}
            </button>
          </form>
        )}
        <div className={encontrada ? "empresa on" : "empresa"} id="emp">
          {encontrada && (
            <>
              <div style={{ flex: 1 }}>
                <div className="t">{nomeDaEmpresa(encontrada.empresa)}</div>
                <div className="m">
                  {descricaoDaEmpresa(encontrada.empresa)}
                </div>
                {encontrada.aviso && (
                  <div className="m" style={{ color: "var(--err)" }}>
                    {encontrada.aviso}
                  </div>
                )}
              </div>
              <button
                className="btn b2"
                onClick={confirmar}
                disabled={confirmando}
              >
                {confirmando ? "Guardando…" : "É essa"}
              </button>
            </>
          )}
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
            {texto ??
              (tema === "sem_empresa" ? (
                "Primeiro me diga o CNPJ da sua empresa, aqui em cima."
              ) : (
                <Resposta tema={tema} contexto={contexto} />
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
