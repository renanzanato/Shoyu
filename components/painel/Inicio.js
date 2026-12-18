import { useState } from "react";
import { cnpjSemPontuacao, formatarCnpj } from "models/apresentacao.js";
import { buscarEmpresa } from "models/cliente.js";
import {
  descricaoDaEmpresa,
  nomeDaEmpresa,
  primeiroNome,
  resumoDoInicio,
} from "models/painel.js";

// /app#inicio. Sem empresa: a pessoa informa o CNPJ (numérico ou
// alfanumérico), o Shoyu acha na Receita e ela confirma. Com empresa: o
// resumo do que o painel já carregou, com atalho para cada aba.

const CLASSE_DA_CERTIDAO = {
  regular: "t-ok",
  pendencia: "t-no",
  vencida: "t-no",
  falha: "t-y",
  consultando: "t-b",
  nao_consultada: "t-n",
};

function mensagemDeErro(erro) {
  if (erro?.status === 400)
    return erro.message || "Esse CNPJ não parece válido.";
  if (erro?.status === 404) return "Não achamos esse CNPJ na Receita Federal.";
  return "Não deu para consultar agora. Tente de novo em alguns minutos.";
}

function BuscaDaEmpresa({ confirmarEmpresa, avisar }) {
  const [cnpj, setCnpj] = useState("");
  const [encontrada, setEncontrada] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  async function procurarEmpresa(evento) {
    evento.preventDefault();
    const limpo = cnpjSemPontuacao(cnpj);
    if (limpo.length !== 14) {
      avisar("O CNPJ tem 14 caracteres. Confira e tente de novo.");
      return;
    }

    setBuscando(true);
    setEncontrada(null);
    try {
      setEncontrada(await buscarEmpresa(limpo, { fetch }));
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
    } catch (erro) {
      avisar(
        erro?.status === 401
          ? "Sua sessão acabou. Entre de novo."
          : "Não deu para guardar a empresa agora. Tente de novo.",
      );
      setConfirmando(false);
    }
  }

  return (
    <div className="box">
      <form className="cnpj" id="fCnpj" onSubmit={procurarEmpresa}>
        <label htmlFor="iCnpj">CNPJ</label>
        <input
          id="iCnpj"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="00.000.000/0001-00"
          autoComplete="off"
          value={cnpj}
          onChange={(evento) => setCnpj(formatarCnpj(evento.target.value))}
        />
        <button className="btn b1" disabled={buscando}>
          {buscando ? "Buscando…" : "Buscar empresa"}
        </button>
      </form>
      <p className="hint">Vale o CNPJ numérico e o alfanumérico.</p>
      <div className={encontrada ? "empresa on" : "empresa"} id="emp">
        {encontrada && (
          <>
            <div style={{ flex: 1 }}>
              <div className="t">{nomeDaEmpresa(encontrada.empresa)}</div>
              <div className="m">{descricaoDaEmpresa(encontrada.empresa)}</div>
              {encontrada.aviso && (
                <div className="m" role="alert" style={{ color: "var(--err)" }}>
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
    </div>
  );
}

function Certidoes({ resumo }) {
  return (
    <section className="resumo-bloco" aria-labelledby="tCertidoes">
      <h2 id="tCertidoes">Certidões automáticas</h2>
      {resumo.consultando && (
        <p className="meta" role="status">
          Consultando nos sites oficiais… pode levar até 2 minutos.
        </p>
      )}
      <ul className="certidoes">
        {resumo.itens.map((certidao) => (
          <li key={certidao.documento} data-documento={certidao.documento}>
            <b>{certidao.nome}</b>
            <span className={`tag ${CLASSE_DA_CERTIDAO[certidao.estado]}`}>
              {certidao.texto}
            </span>
            {certidao.comprovante && (
              <a
                className="meta"
                href={certidao.comprovante}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ver a certidão
              </a>
            )}
          </li>
        ))}
      </ul>
      {resumo.erro && (
        <p className="meta" role="alert" style={{ color: "var(--err)" }}>
          {resumo.erro}
        </p>
      )}
    </section>
  );
}

function ResumoDaEmpresa({ resumo }) {
  const { empresa, certidoes, contadores } = resumo;

  return (
    <div className="resumo">
      <section className="resumo-bloco" aria-labelledby="tEmpresa">
        <p className="eyebrow">sua empresa</p>
        <h2 id="tEmpresa">{empresa.nome}</h2>
        <p className="meta">{empresa.descricao}</p>
        <p>
          <span className={`tag ${empresa.podeLicitar ? "t-ok" : "t-no"}`}>
            {empresa.situacao}
          </span>
        </p>
        {empresa.alertas.map((alerta) => (
          <p key={alerta} role="alert" style={{ color: "var(--err)" }}>
            {alerta}
          </p>
        ))}
      </section>
      <div className="kpis">
        {contadores.map((contador) => (
          <a
            className={contador.destaque ? "kpi atalho hl" : "kpi atalho"}
            href={`#${contador.aba}`}
            key={contador.aba}
            data-aba={contador.aba}
          >
            <p className="eyebrow">{contador.titulo}</p>
            <div className="v">{contador.valor ?? "—"}</div>
            <div className="meta">{contador.detalhe}</div>
            <div className="ir">{contador.acao} →</div>
          </a>
        ))}
      </div>
      <Certidoes resumo={certidoes} />
    </div>
  );
}

export default function Inicio({
  usuario,
  empresa,
  aviso,
  confirmarEmpresa,
  editais,
  funil,
  documentos,
  certidoes,
  avisar,
}) {
  const nome = primeiroNome(usuario);

  return (
    <div className={empresa ? "home com-empresa" : "home"}>
      <h1 className="hello">
        Olá{nome ? `, ${nome}` : ""}, <em>como vai?</em>
      </h1>
      <p className="sub" id="homeSub">
        {empresa
          ? "O resumo da sua empresa no Shoyu."
          : "Comece pelo CNPJ da sua empresa. O Shoyu acha os editais do seu ramo."}
      </p>
      {empresa ? (
        <ResumoDaEmpresa
          resumo={resumoDoInicio({
            empresa,
            aviso,
            editais,
            funil,
            documentos,
            certidoes,
          })}
        />
      ) : (
        <BuscaDaEmpresa confirmarEmpresa={confirmarEmpresa} avisar={avisar} />
      )}
    </div>
  );
}
