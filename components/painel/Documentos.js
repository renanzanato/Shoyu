import { useState } from "react";
import { SemEmpresa } from "components/painel/Acompanhamento.js";
import { Carregando, FalhaAoCarregar } from "components/painel/Estado.js";
import { linkDoDocumento } from "models/cliente.js";
import {
  ordenarDocumentosPorUrgencia,
  problemaDoEnvio,
  textoDasPendencias,
} from "models/painel.js";
import { TEXTOS_DA_SITUACAO } from "models/prontidao.js";

// A aba Documentos do painel (/app#documentos): os documentos da empresa
// com a validade e a situação de hoje, e, na própria linha, Enviar ou
// Trocar o PDF, Baixar o que está guardado e Como obter (ou Renovar).
//
// documentos: as linhas de models/painel.js (linhaDoDocumento).
// enviar(tipo, arquivo, validade) grava o PDF e devolve uma promessa; lança
// Error com a mensagem para a pessoa.

function ComoObter({ documento }) {
  if (!documento.precisaAcao || !documento.comoObter) return null;

  const externo = documento.comoObter.startsWith("https://");

  return (
    <a
      className="btn b3"
      href={documento.comoObter}
      {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={`Como obter: ${documento.nome}`}
    >
      {documento.situacao === "faltando" ? "Como obter" : "Renovar"}
    </a>
  );
}

function FormularioDeEnvio({ documento, enviar, fechar }) {
  const [erro, setErro] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const id = `envio-${documento.tipo}`;

  async function aoEnviar(evento) {
    evento.preventDefault();
    const campos = evento.currentTarget.elements;
    const arquivo = campos.arquivo.files?.[0] ?? null;
    const validade = campos.validade?.value || null;

    const problema = problemaDoEnvio(documento, { arquivo, validade });
    if (problema) return setErro(problema);

    setErro(null);
    setEnviando(true);

    try {
      await enviar(documento.tipo, arquivo, validade);
      fechar();
    } catch (falha) {
      setErro(falha.message);
      setEnviando(false);
    }
  }

  return (
    <form className="form-de-envio" onSubmit={aoEnviar} noValidate>
      <div className="fld">
        <label htmlFor={`${id}-arquivo`}>Arquivo em PDF, até 5 MB</label>
        <input
          id={`${id}-arquivo`}
          name="arquivo"
          type="file"
          accept="application/pdf,.pdf"
          required
        />
      </div>
      {documento.temValidade && (
        <div className="fld">
          <label htmlFor={`${id}-validade`}>Válida até</label>
          <input
            id={`${id}-validade`}
            name="validade"
            type="date"
            required
            defaultValue={documento.validadeEnviada ?? ""}
          />
        </div>
      )}
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acts">
        <button className="btn b1" type="submit" disabled={enviando}>
          {enviando ? "Enviando…" : "Salvar"}
        </button>
        <button className="btn b3" type="button" onClick={fechar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Linha({ documento, aberto, abrir, fechar, enviar }) {
  const enviado = documento.nomeDoArquivo !== null;

  return (
    <tbody data-tipo={documento.tipo}>
      <tr>
        <td data-rotulo="Documento">
          {documento.nome}
          {enviado ? (
            <span className="meta arquivo">{documento.nomeDoArquivo}</span>
          ) : (
            documento.conferida && (
              <span className="meta arquivo">Conferida pelo Shoyu</span>
            )
          )}
        </td>
        <td className="meta" data-rotulo="Validade">
          {documento.validade}
        </td>
        <td data-rotulo="Situação">
          <span className={`tag ${documento.classe}`}>
            {(
              TEXTOS_DA_SITUACAO[documento.situacao] ?? documento.situacao
            ).toLowerCase()}
          </span>
        </td>
        <td className="acoes-do-documento">
          <div className="acts">
            <button
              className={enviado ? "btn b3" : "btn b1"}
              type="button"
              onClick={aberto ? fechar : abrir}
              aria-expanded={aberto}
              aria-controls={`envio-${documento.tipo}`}
            >
              {enviado ? "Trocar" : "Enviar"}
            </button>
            {enviado && (
              <a
                className="btn b3"
                href={linkDoDocumento(documento.tipo)}
                download
              >
                Baixar
              </a>
            )}
            <ComoObter documento={documento} />
          </div>
        </td>
      </tr>
      {aberto && (
        <tr className="linha-de-envio" id={`envio-${documento.tipo}`}>
          <td colSpan={4}>
            <FormularioDeEnvio
              documento={documento}
              enviar={enviar}
              fechar={fechar}
            />
          </td>
        </tr>
      )}
    </tbody>
  );
}

export default function Documentos({
  empresa,
  documentos,
  enviar,
  abertoInicial = null,
  estado = documentos === null ? "carregando" : "pronto",
  tentarDeNovo,
}) {
  const [aberto, setAberto] = useState(abertoInicial);
  const ordenados = documentos
    ? ordenarDocumentosPorUrgencia(documentos)
    : documentos;

  return (
    <>
      <p className="eyebrow">habilitação</p>
      <h1>Documentos e certidões</h1>
      <p className="lead">
        O Shoyu consulta sozinho as certidões federal, do FGTS e trabalhista e
        mostra a validade de cada documento. Os outros, envie em PDF aqui.
      </p>
      {empresa && documentos && (
        <p className="pendencias-de-documento" role="status">
          {textoDasPendencias(documentos)}
        </p>
      )}
      {!empresa ? (
        <SemEmpresa oQue="ver os documentos dela" />
      ) : estado === "erro" ? (
        <FalhaAoCarregar oQue="os documentos" tentarDeNovo={tentarDeNovo} />
      ) : documentos === null ? (
        <Carregando oQue="os documentos" />
      ) : documentos.length === 0 ? (
        <div className="empty">
          Nenhum documento na lista ainda. Quando o Shoyu montar a lista da sua
          empresa, os documentos aparecem aqui.
        </div>
      ) : (
        <table className="docs">
          <thead>
            <tr>
              <th>Documento</th>
              <th>Validade</th>
              <th>Situação</th>
              <th>
                <span className="sr">Ações</span>
              </th>
            </tr>
          </thead>
          {ordenados.map((documento) => (
            <Linha
              key={documento.tipo}
              documento={documento}
              aberto={aberto === documento.tipo}
              abrir={() => setAberto(documento.tipo)}
              fechar={() => setAberto(null)}
              enviar={enviar}
            />
          ))}
        </table>
      )}
    </>
  );
}
