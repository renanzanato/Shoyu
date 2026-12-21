import { useEffect, useState } from "react";
import { SemEmpresa } from "components/painel/Acompanhamento.js";
import { Carregando, FalhaAoCarregar } from "components/painel/Estado.js";
import { avisoParaTela } from "models/painel.js";
import {
  MAXIMO_DA_RESPOSTA,
  MAXIMO_DO_MOTIVO,
} from "models/textos-da-sessao-publica.js";

// A ordem da pessoa num aviso da sessão pública (issue #70): na convocação,
// um clique aprova anexar os documentos em dia; no recurso, ela escreve o
// motivo e manda; na mensagem do pregoeiro, ela edita o rascunho e manda
// (#85). Sem isso, o Shoyu não faz nada na plataforma.
// O que a pessoa escreve: o motivo do recurso, ou a resposta ao pregoeiro
// (com o rascunho do Shoyu para editar).
const CAMPOS_DE_TEXTO = {
  recurso: {
    chave: "motivo",
    rotulo: "Motivo do recurso (escrito por você)",
    maximo: MAXIMO_DO_MOTIVO,
    botao: "Registrar a intenção de recurso",
    enviando: "Registrando...",
  },
  resposta: {
    chave: "texto",
    rotulo: "Resposta ao pregoeiro (revise antes de mandar)",
    maximo: MAXIMO_DA_RESPOSTA,
    botao: "Aprovo: mandar ao pregoeiro",
    enviando: "Mandando...",
  },
};

function OrdemDaPessoa({ ordem, aprovar }) {
  const [texto, setTexto] = useState(
    ordem.tipo === "resposta" ? ordem.sugestao : "",
  );
  const [situacao, setSituacao] = useState({ estado: "esperando" });

  async function mandar(corpo) {
    setSituacao({ estado: "enviando" });

    try {
      const { pendencia } = await aprovar(ordem.pendenciaId, corpo);
      setSituacao(
        pendencia.estado === "enviada"
          ? { estado: "feito", texto: "Feito: o Shoyu enviou na plataforma." }
          : {
              estado: "erro",
              texto:
                "O envio parou no meio. O Shoyu não repete: confira na plataforma e na aba Acesso.",
            },
      );
    } catch (erro) {
      setSituacao({ estado: "erro", texto: erro.message });
    }
  }

  if (situacao.estado === "feito") {
    return <p className="ordem-feita">{situacao.texto}</p>;
  }

  const enviando = situacao.estado === "enviando";
  const campo = CAMPOS_DE_TEXTO[ordem.tipo];

  return (
    <div className="ordem-da-pessoa">
      {ordem.tipo === "convocacao" ? (
        <>
          <ul>
            {ordem.documentos.map((documento) => (
              <li key={documento.tipo}>{documento.nome}</li>
            ))}
            {ordem.faltando.map((pedido) => (
              <li key={pedido} className="faltando">
                Faltando: {pedido}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn b1"
            disabled={enviando}
            onClick={() =>
              mandar({ documentos: ordem.documentos.map(({ tipo }) => tipo) })
            }
          >
            {enviando
              ? "Anexando..."
              : `Aprovo: anexar ${ordem.documentos.length === 1 ? "este documento" : `estes ${ordem.documentos.length} documentos`}`}
          </button>
        </>
      ) : (
        <form
          onSubmit={(evento) => {
            evento.preventDefault();
            mandar({ [campo.chave]: texto });
          }}
        >
          <label>
            {campo.rotulo}
            <textarea
              value={texto}
              maxLength={campo.maximo}
              onChange={(evento) => setTexto(evento.target.value)}
            />
          </label>
          <button
            type="submit"
            className="btn b1"
            disabled={enviando || texto.trim() === ""}
          >
            {enviando ? campo.enviando : campo.botao}
          </button>
        </form>
      )}
      {situacao.estado === "erro" && (
        <p className="ordem-com-erro" role="alert">
          {situacao.texto}
        </p>
      )}
    </div>
  );
}

// Quem espera a ordem da pessoa vem primeiro. A ordem relativa dos outros
// fica: a API manda o mais novo antes.
function telasDosAvisos(avisos) {
  return avisos
    .map((aviso) => avisoParaTela(aviso))
    .sort((a, b) => Number(Boolean(b.ordem)) - Number(Boolean(a.ordem)));
}

function textoDaEspera(quantos) {
  return quantos === 1
    ? "1 aviso espera a sua ordem."
    : `${quantos} avisos esperam a sua ordem.`;
}

// A aba Avisos: o que o Shoyu avisou por conta própria, só eventos com prazo
// ou resultado (ADR 0003). O link do e-mail abre /app#aviso-<id>, e o aviso
// fica em destaque. O prazo da sessão pública vem em destaque.
export default function Avisos({
  empresa,
  avisos,
  emFoco,
  marcarLido,
  aprovarPendencia,
  estado = "pronto",
  tentarDeNovo,
}) {
  useEffect(() => {
    if (!emFoco) return;
    document
      .getElementById(`aviso-${emFoco}`)
      ?.scrollIntoView({ block: "center" });
  }, [emFoco, avisos]);

  return (
    <>
      <p className="eyebrow">o que o Shoyu viu por você</p>
      <h1>Avisos</h1>
      <p className="lead">
        Quando sai o resultado de um edital do seu Funil, quando o pregoeiro
        convoca a sua empresa ou abre o prazo de recurso, ou quando o Shoyu para
        no Compras.gov.br e precisa de você, ele avisa aqui e por e-mail.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="receber avisos" />
      ) : estado === "carregando" ? (
        <Carregando oQue="os avisos" />
      ) : estado === "erro" ? (
        <FalhaAoCarregar oQue="os avisos" tentarDeNovo={tentarDeNovo} />
      ) : avisos.length === 0 ? (
        <div className="empty">Nenhum aviso por enquanto.</div>
      ) : (
        <Lista
          avisos={telasDosAvisos(avisos)}
          emFoco={emFoco}
          marcarLido={marcarLido}
          aprovarPendencia={aprovarPendencia}
        />
      )}
    </>
  );
}

function Lista({ avisos, emFoco, marcarLido, aprovarPendencia }) {
  const esperando = avisos.filter((aviso) => aviso.ordem).length;

  return (
    <>
      {esperando > 0 && (
        <p className="espera-ordem" role="status">
          {textoDaEspera(esperando)}
        </p>
      )}
      <ul className="avisos">
        {avisos.map((aviso) => (
          <li
            key={aviso.id}
            id={`aviso-${aviso.id}`}
            data-aviso={aviso.id}
            className={[
              "aviso-do-shoyu",
              aviso.lido ? null : "nao-lido",
              aviso.id === emFoco ? "em-foco" : null,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <b>{aviso.titulo}</b>
            {aviso.prazo && (
              <p className="prazo-do-aviso">Prazo: {aviso.prazo}</p>
            )}
            {aviso.restante && (
              <p className="restante-do-aviso">{aviso.restante}</p>
            )}
            <span className="meta">
              {aviso.edital} · {aviso.quando}
            </span>
            <p>
              {aviso.detalhe}{" "}
              {aviso.fora ? (
                <a href={aviso.link} target="_blank" rel="noopener noreferrer">
                  {aviso.textoDoLink}
                </a>
              ) : (
                <a href={aviso.link}>{aviso.textoDoLink}</a>
              )}
            </p>
            {aviso.ordem && (
              <OrdemDaPessoa ordem={aviso.ordem} aprovar={aprovarPendencia} />
            )}
            {!aviso.lido && (
              <button
                type="button"
                className="btn b3"
                onClick={() => marcarLido(aviso.id)}
              >
                Marcar como lido
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
