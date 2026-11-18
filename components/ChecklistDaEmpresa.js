import { useEffect, useState } from "react";
import { CATEGORIAS } from "models/categorias-de-exigencia.js";
import documentos from "models/documentos.js";

// O checklist da empresa para o edital: o que o Shoyu confere sozinho pelo
// CNPJ (sanções, ramo, porte) e os documentos que as exigências pedem, cada
// um com a situação para a empresa (models/documentos.js).
//
// O que a empresa marca ("tenho", validade) fica só neste navegador
// (localStorage), por CNPJ, e vale para todos os editais: o Shoyu ainda não
// tem login, e no banco qualquer pessoa que digitasse o CNPJ veria e
// mudaria a lista.

const SITUACOES = {
  conferido: "Conferido pelo Shoyu",
  problema: "Problema",
  tenho: "Tenho",
  vencido: "Vencido",
  falta: "Falta",
  preparar: "A preparar",
};

const VERIFICACOES = {
  ok: "OK",
  alerta: "Atenção",
  problema: "Problema",
  nao_conferido: "Não conferido",
};

function chaveNoNavegador(cnpj) {
  return `shoyu:documentos:${cnpj}`;
}

// Em janela anônima ou com o armazenamento bloqueado, o localStorage pode
// faltar ou lançar erro: o checklist funciona igual, só não lembra.
function lerMarcados(cnpj) {
  try {
    const salvo = JSON.parse(localStorage.getItem(chaveNoNavegador(cnpj)));

    return salvo && typeof salvo === "object" ? salvo : {};
  } catch {
    return {};
  }
}

function guardarMarcados(cnpj, marcados) {
  try {
    localStorage.setItem(chaveNoNavegador(cnpj), JSON.stringify(marcados));
  } catch {
    // Sem armazenamento: a marcação vale até fechar a página.
  }
}

function Paginas({ exigencias, arquivo }) {
  const paginas = [...new Set(exigencias.map((e) => e.pagina))].sort(
    (a, b) => a - b,
  );

  return (
    <span className="suave">
      {" "}
      (edital, página{paginas.length > 1 ? "s" : ""}{" "}
      {paginas.map((pagina, indice) => (
        <span key={pagina}>
          {indice > 0 && ", "}
          {arquivo.no_zip ? (
            pagina
          ) : (
            <a
              href={`${arquivo.url}#page=${pagina}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {pagina}
            </a>
          )}
        </span>
      ))}
      )
    </span>
  );
}

function ItemDoChecklist({ item, marcado, arquivo, onMarcar }) {
  const catalogo = documentos.DOCUMENTOS[item.documento];

  return (
    <li data-situacao={item.situacao} style={{ marginBottom: 12 }}>
      <strong>{item.nome}</strong>: {SITUACOES[item.situacao]}
      <Paginas exigencias={item.exigencias} arquivo={arquivo} />
      {item.detalhe && <div className="suave">{item.detalhe}</div>}
      {!catalogo.conferido && (
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
          <label>
            <input
              type="checkbox"
              checked={marcado?.tem === true}
              onChange={(evento) => onMarcar({ tem: evento.target.checked })}
            />{" "}
            {catalogo.preparar ? "Pronto" : "Tenho"}
          </label>
          {item.pedeValidade && (
            <label>
              Válido até{" "}
              <input
                type="date"
                value={marcado?.validade ?? ""}
                onChange={(evento) =>
                  onMarcar({ validade: evento.target.value || null })
                }
              />
            </label>
          )}
        </div>
      )}
    </li>
  );
}

function Resumo({ resumo }) {
  const partes = [
    resumo.faltam === 0
      ? `Nenhum documento faltando de ${resumo.total}`
      : `Faltam ${resumo.faltam} de ${resumo.total} documentos`,
  ];

  if (resumo.preparar > 0) partes.push(`${resumo.preparar} a preparar`);

  return <p style={{ fontWeight: 600 }}>{partes.join(", ")}.</p>;
}

function ChecklistDaEmpresa({ empresa, edital, lidas }) {
  const [marcados, setMarcados] = useState({});

  // Só no navegador: no servidor não há localStorage, e a primeira tela
  // sai sem marcação.
  useEffect(() => {
    setMarcados(lerMarcados(empresa.cnpj));
  }, [empresa.cnpj]);

  function marcar(chave, mudanca) {
    setMarcados((atuais) => {
      const proximos = {
        ...atuais,
        [chave]: { tem: false, validade: null, ...atuais[chave], ...mudanca },
      };

      guardarMarcados(empresa.cnpj, proximos);

      return proximos;
    });
  }

  const verificacoes = documentos.verificar({
    empresa,
    edital,
    sancoes: empresa.sancoes,
  });
  const checklist =
    lidas?.situacao === "lidas"
      ? documentos.montarChecklist({
          exigencias: lidas.exigencias,
          empresa,
          marcados,
          prazo: edital.data_encerramento_proposta,
        })
      : null;

  return (
    <section className="cartao" aria-label="Checklist da empresa">
      <h2 style={{ fontSize: "1.1rem", marginTop: 0 }}>
        Checklist da {empresa.razao_social}
      </h2>

      <ul style={{ paddingLeft: 20 }} aria-label="Conferido pelo CNPJ">
        {verificacoes.map((verificacao) => (
          <li key={verificacao.id} data-situacao={verificacao.situacao}>
            <strong>{VERIFICACOES[verificacao.situacao]}:</strong>{" "}
            {verificacao.texto}
          </li>
        ))}
      </ul>

      {checklist === null ? (
        <p className="suave">
          Leia as exigências do edital (acima) para ver os documentos que
          faltam.
        </p>
      ) : (
        <>
          <Resumo resumo={checklist.resumo} />
          {Object.entries(CATEGORIAS).map(([categoria, nome]) => {
            const itens = checklist.itens.filter(
              (item) => item.categoria === categoria,
            );

            if (itens.length === 0) return null;

            return (
              <div key={categoria}>
                <h3 style={{ fontSize: "1rem" }}>{nome}</h3>
                <ul style={{ paddingLeft: 20 }}>
                  {itens.map((item) => (
                    <ItemDoChecklist
                      key={item.chave}
                      item={item}
                      marcado={marcados[item.chave]}
                      arquivo={lidas.arquivo}
                      onMarcar={(mudanca) => marcar(item.chave, mudanca)}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
          <p className="suave" style={{ margin: "16px 0 0" }}>
            O que você marca fica só neste navegador e vale para os outros
            editais desta empresa. As certidões precisam valer até o prazo da
            proposta.
          </p>
        </>
      )}
    </section>
  );
}

export default ChecklistDaEmpresa;
