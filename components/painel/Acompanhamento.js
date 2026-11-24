import { colunasDoFunil, proximaEtapa } from "models/painel.js";
import { TEXTOS } from "models/situacao-do-documento.js";

function SemEmpresa({ oQue }) {
  return (
    <div className="empty">
      Informe o CNPJ da sua empresa no <a href="#inicio">Início</a> para {oQue}.
    </div>
  );
}

export function Funil({ empresa, funil, avancar }) {
  const colunas = colunasDoFunil(funil.etapas, funil.itens);

  return (
    <>
      <p className="eyebrow">oportunidades em andamento</p>
      <h1>Funil</h1>
      <p className="lead">
        Do “quero participar” ao resultado. Avance cada edital quando terminar
        uma etapa.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="montar o seu funil" />
      ) : (
        <div className="kanban" id="kanban">
          {funil.etapas.map((etapa) => {
            const itens = colunas[etapa.id];
            const destino = proximaEtapa(funil.etapas, etapa.id);
            return (
              <div className="col" key={etapa.id}>
                <h5>
                  <span>{etapa.nome}</span>
                  <span>{itens.length}</span>
                </h5>
                {itens.length ? (
                  itens.map((item) => (
                    <div className="kc" key={item.id}>
                      <b>{item.titulo}</b>
                      <span className="meta">{item.resumo}</span>
                      {destino && (
                        <>
                          <br />
                          <button
                            className="mv"
                            onClick={() => avancar(item, destino)}
                          >
                            avançar →
                          </button>
                        </>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="meta" style={{ padding: 8 }}>
                    vazio
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function AcaoDoDocumento({ documento }) {
  if (!documento.precisaAcao || !documento.comoObter) return null;

  const externo = documento.comoObter.startsWith("https://");

  return (
    <a
      className="btn b1"
      style={{ padding: "8px 14px", fontSize: 13, textDecoration: "none" }}
      href={documento.comoObter}
      {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={`Como obter: ${documento.nome}`}
    >
      {documento.situacao === "faltando" ? "Como obter" : "Renovar"}
    </a>
  );
}

export function Documentos({ empresa, documentos }) {
  return (
    <>
      <p className="eyebrow">habilitação</p>
      <h1>Documentos e certidões</h1>
      <p className="lead">
        O Shoyu consulta sozinho as certidões federal, do FGTS e trabalhista e
        mostra a validade de cada documento.
      </p>
      {!empresa ? (
        <SemEmpresa oQue="ver os documentos dela" />
      ) : documentos === null ? (
        <div className="empty">Carregando os documentos…</div>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>Validade</th>
                <th>Situação</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="docs">
              {documentos.map((documento) => (
                <tr key={documento.tipo}>
                  <td>{documento.nome}</td>
                  <td className="meta">{documento.validade}</td>
                  <td>
                    <span className={`tag ${documento.classe}`}>
                      {(
                        TEXTOS[documento.situacao] ?? documento.situacao
                      ).toLowerCase()}
                    </span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <AcaoDoDocumento documento={documento} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="meta" style={{ marginTop: 16 }}>
            <a href="/documentos" style={{ color: "var(--azul7)" }}>
              Enviar ou trocar os arquivos dos documentos →
            </a>
          </p>
        </>
      )}
    </>
  );
}
