import { useState } from "react";
import { avisos, documentos, etapas } from "models/prototipo/painel.js";

export function Funil({ funil, avancar }) {
  return (
    <>
      <p className="eyebrow">oportunidades em andamento</p>
      <h1>Funil</h1>
      <p className="lead">
        Do "quero participar" ao resultado. Avance cada edital quando terminar
        uma etapa.
      </p>
      <div className="kanban" id="kanban">
        {etapas.map((etapa, indice) => {
          const itens = funil[etapa];
          const destino = etapas[indice + 1];
          return (
            <div className="col" key={etapa}>
              <h5>
                <span>{etapa}</span>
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
                          onClick={() => avancar(etapa, destino, item)}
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
    </>
  );
}

const classeDaSituacao = { ok: "t-ok", w: "t-y", no: "t-no" };

export function Documentos({ avisar }) {
  return (
    <>
      <p className="eyebrow">habilitação</p>
      <h1>Documentos e certidões</h1>
      <p className="lead">
        A Shoyu avisa no WhatsApp 15 dias antes de cada certidão vencer.
      </p>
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
          {documentos.map(({ nome, validade, situacao, rotulo }) => (
            <tr key={nome}>
              <td>{nome}</td>
              <td className="meta">{validade}</td>
              <td>
                <span className={`tag ${classeDaSituacao[situacao]}`}>
                  {rotulo}
                </span>
              </td>
              <td style={{ textAlign: "right" }}>
                {situacao !== "ok" && (
                  <button
                    className="btn b1"
                    style={{ padding: "8px 14px", fontSize: 13 }}
                    onClick={() =>
                      avisar("Abriria o site do órgão emissor (rascunho)")
                    }
                    aria-label={`Renovar ${nome}`}
                  >
                    Renovar
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function Configuracoes() {
  const [preferencias, setPreferencias] = useState(() =>
    Object.fromEntries(avisos.map(({ titulo, ativo }) => [titulo, ativo])),
  );

  function alternar(titulo) {
    setPreferencias((atuais) => ({ ...atuais, [titulo]: !atuais[titulo] }));
  }

  return (
    <>
      <p className="eyebrow">sua conta</p>
      <h1>Configurações</h1>
      <p className="lead">Como e quando a Shoyu fala com você.</p>
      <div className="set">
        {avisos.map(({ titulo, descricao }) => (
          <div className="sw" key={titulo}>
            <div>
              <b>{titulo}</b>
              <div className="meta">{descricao}</div>
            </div>
            <button
              className={preferencias[titulo] ? "tg" : "tg off"}
              aria-label={titulo}
              role="switch"
              aria-checked={preferencias[titulo]}
              onClick={() => alternar(titulo)}
            />
          </div>
        ))}
        <div className="sw">
          <div>
            <b>Onde vender</b>
            <div className="meta">
              municípios, estados e União · raio de 300 km
            </div>
          </div>
          <button className="btn b3">Editar</button>
        </div>
      </div>
    </>
  );
}
