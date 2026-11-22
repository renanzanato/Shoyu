import { useState } from "react";
import { TEXTOS, textoDoResumo } from "models/situacao-do-documento.js";

// A tabela dos documentos da empresa (/documentos): cada um com a situação
// (marcador colorido e texto), a validade e os botões Enviar ou Trocar,
// Baixar e Como obter. No celular cada linha vira um cartão (globais.css).
//
// documentos e resumo vêm de GET /api/v1/minha-empresa/documentos.
// onEnviar(tipo, arquivo, validade) manda o PDF e devolve uma promessa;
// lança Error com a mensagem para a pessoa.

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

function dataBrasileira(data) {
  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

function textoDaValidade(documento) {
  if (!documento.temValidade) return "Não vence";
  const validade =
    documento.enviado?.validade ?? documento.consultada?.validade;
  if (!validade) return "-";

  return dataBrasileira(validade);
}

function linkDoDownload(tipo) {
  return `/api/v1/minha-empresa/documentos/${tipo}`;
}

function ComoObter({ link }) {
  const externo = link.startsWith("https://");

  return (
    <a
      className="botao botao-secundario botao-pequeno"
      href={link}
      {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      Como obter
    </a>
  );
}

function FormularioDeEnvio({ documento, enviando, onEnviar, onCancelar }) {
  const [erro, setErro] = useState(null);
  const id = `envio-${documento.tipo}`;

  async function enviar(evento) {
    evento.preventDefault();
    setErro(null);

    const formulario = evento.currentTarget;
    const arquivo = formulario.elements.arquivo.files?.[0];
    const validade = formulario.elements.validade?.value ?? null;

    if (!arquivo) return setErro("Escolha o arquivo PDF.");
    if (arquivo.size > TAMANHO_MAXIMO) {
      return setErro("O arquivo pode ter até 5 MB.");
    }

    try {
      await onEnviar(documento.tipo, arquivo, validade);
    } catch (falha) {
      setErro(falha.message);
    }
  }

  return (
    <form className="envio" onSubmit={enviar}>
      <label htmlFor={`${id}-arquivo`}>Arquivo em PDF, até 5 MB</label>
      <input
        id={`${id}-arquivo`}
        name="arquivo"
        type="file"
        accept="application/pdf,.pdf"
        required
      />
      {documento.temValidade && (
        <>
          <label htmlFor={`${id}-validade`}>Válida até</label>
          <input
            id={`${id}-validade`}
            name="validade"
            type="date"
            required
            defaultValue={documento.enviado?.validade ?? ""}
          />
        </>
      )}
      {erro && (
        <p className="mensagem mensagem-erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <button
          className="botao botao-pequeno"
          type="submit"
          disabled={enviando}
        >
          {enviando ? "Enviando..." : "Salvar"}
        </button>
        <button className="link" type="button" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Linha({ documento, aberto, enviando, onAbrir, onFechar, onEnviar }) {
  const enviado = documento.enviado !== null;

  async function enviarEFechar(...argumentos) {
    await onEnviar(...argumentos);
    onFechar();
  }

  return (
    <tr data-tipo={documento.tipo}>
      <td data-rotulo="Documento">
        <strong>{documento.nome}</strong>
        {documento.consultada && (
          <span className="pequeno suave arquivo-enviado">
            Conferida pelo Shoyu
          </span>
        )}
        {enviado && (
          <span className="pequeno suave arquivo-enviado">
            {documento.enviado.nomeArquivo}
          </span>
        )}
      </td>
      <td data-rotulo="Situação">
        <span className="situacao">
          <span
            className={`marcador marcador-${documento.situacao}`}
            aria-hidden="true"
          ></span>
          {TEXTOS[documento.situacao]}
        </span>
      </td>
      <td data-rotulo="Validade">{textoDaValidade(documento)}</td>
      <td data-rotulo="Ações">
        <div className="acoes">
          <button
            className={`botao botao-pequeno${enviado ? " botao-secundario" : ""}`}
            type="button"
            onClick={onAbrir}
            aria-expanded={aberto}
          >
            {enviado ? "Trocar" : "Enviar"}
          </button>
          {enviado && (
            <a
              className="botao botao-secundario botao-pequeno"
              href={linkDoDownload(documento.tipo)}
              download
            >
              Baixar
            </a>
          )}
          <ComoObter link={documento.comoObter} />
        </div>
        {aberto && (
          <FormularioDeEnvio
            documento={documento}
            enviando={enviando}
            onEnviar={enviarEFechar}
            onCancelar={onFechar}
          />
        )}
      </td>
    </tr>
  );
}

export default function DocumentosDaEmpresa({
  documentos,
  resumo,
  onEnviar,
  enviando = null,
  erro = null,
  abertoInicial = null,
}) {
  const [aberto, setAberto] = useState(abertoInicial);

  return (
    <section className="documentos-da-empresa">
      <p className="resumo-dos-documentos" aria-live="polite">
        {textoDoResumo(resumo)}
      </p>
      {erro && (
        <p className="mensagem mensagem-erro" role="alert">
          {erro}
        </p>
      )}
      <table className="tabela-de-documentos">
        <thead>
          <tr>
            <th scope="col">Documento</th>
            <th scope="col">Situação</th>
            <th scope="col">Validade</th>
            <th scope="col">Ações</th>
          </tr>
        </thead>
        <tbody>
          {documentos.map((documento) => (
            <Linha
              key={documento.tipo}
              documento={documento}
              aberto={aberto === documento.tipo}
              enviando={enviando === documento.tipo}
              onAbrir={() => setAberto(documento.tipo)}
              onFechar={() => setAberto(null)}
              onEnviar={onEnviar}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}
