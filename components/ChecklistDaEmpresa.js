import { useEffect, useState } from "react";
import { CATEGORIAS } from "models/categorias-de-exigencia.js";
import documentos from "models/documentos.js";
import minhaEmpresa from "models/minha-empresa.js";

// O checklist da empresa para o edital: o que o Shoyu confere sozinho pelo
// CNPJ (sanções, ramo, porte), os documentos que as exigências pedem, cada
// um com a situação para a empresa (models/documentos.js), e as certidões
// consultadas automaticamente (models/certidoes.js), que valem mais que a
// marcação.
//
// O que a empresa marca ("tenho", validade) vale para todos os editais. Na
// empresa que a pessoa acompanha, fica guardado no Shoyu, só para ela; nas
// outras (e para quem não entrou), só neste navegador (localStorage), por
// CNPJ. Ver models/minha-empresa.js.
//
// No visual unificado: as classes estão em public/css/edital.css.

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

// As páginas de cada arquivo de onde saíram as exigências do item: o
// principal aparece como "edital"; os outros (o TR, por exemplo), pelo nome.
function Paginas({ exigencias, arquivo }) {
  const porArquivo = new Map();

  for (const exigencia of exigencias) {
    const deOnde = exigencia.arquivo ?? arquivo;

    if (!porArquivo.has(deOnde.url)) {
      porArquivo.set(deOnde.url, { arquivo: deOnde, paginas: new Set() });
    }

    porArquivo.get(deOnde.url).paginas.add(exigencia.pagina);
  }

  return (
    <span className="fraco">
      {" ("}
      {[...porArquivo.values()].map(({ arquivo: deOnde, paginas }, indice) => (
        <span key={deOnde.url}>
          {indice > 0 && "; "}
          <PaginasDoArquivo
            nome={deOnde.url === arquivo.url ? "edital" : deOnde.titulo}
            arquivo={deOnde.url === arquivo.url ? arquivo : deOnde}
            paginas={[...paginas].sort((a, b) => a - b)}
          />
        </span>
      ))}
      )
    </span>
  );
}

function PaginasDoArquivo({ nome, arquivo, paginas }) {
  return (
    <>
      {nome}, página{paginas.length > 1 ? "s" : ""}{" "}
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
    </>
  );
}

function ItemDoChecklist({ item, marcado, arquivo, onMarcar }) {
  const catalogo = documentos.DOCUMENTOS[item.documento];

  return (
    <li className="item-do-checklist" data-situacao={item.situacao}>
      <div>
        <strong>{item.nome}</strong>:{" "}
        <span className="estado">{SITUACOES[item.situacao]}</span>
        <Paginas exigencias={item.exigencias} arquivo={arquivo} />
      </div>
      {item.detalhe && <div className="fraco">{item.detalhe}</div>}
      {item.certidao?.comprovante && (
        <div>
          <a
            href={item.certidao.comprovante}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ver a certidão
          </a>
        </div>
      )}
      {!catalogo.conferido && !item.certidao && (
        <div className="marcacoes">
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

  return <p className="resumo-do-checklist">{partes.join(", ")}.</p>;
}

// O botão que consulta as certidões federal, FGTS e trabalhista na
// Infosimples (POST /api/v1/empresas/<cnpj>/certidoes). Cada consulta custa,
// por isso só no clique.
// Com `sozinho`, consulta ao abrir, sem esperar o clique: o servidor já viu
// que falta certidão válida e que a consulta não foi feita há pouco.
function ConsultaDeCertidoes({ cnpj, onConsultadas, sozinho }) {
  const [carregando, setCarregando] = useState(sozinho);
  const [erro, setErro] = useState(null);
  const [falhas, setFalhas] = useState({});

  async function consultar() {
    setCarregando(true);
    setErro(null);

    try {
      const resposta = await fetch(`/api/v1/empresas/${cnpj}/certidoes`, {
        method: "POST",
      });
      const corpo = await resposta.json().catch(() => null);

      if (resposta.ok) {
        onConsultadas(corpo.certidoes);
        setFalhas(corpo.falhas ?? {});
      } else {
        setErro(corpo?.erro ?? "Não conseguimos consultar as certidões agora.");
      }
    } catch {
      setErro("Não conseguimos consultar as certidões agora.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (sozinho) consultar();
    // Só ao abrir a página.
  }, []);

  return (
    <div className="consulta-de-certidoes">
      <button
        className="btn b3"
        type="button"
        onClick={consultar}
        disabled={carregando}
      >
        {carregando
          ? "Consultando as certidões nos sites oficiais... pode levar até 2 minutos"
          : "Consultar certidões federal, FGTS e trabalhista"}
      </button>
      {erro && (
        <p className="aviso" role="status">
          {erro}
        </p>
      )}
      {Object.entries(falhas).map(([documento, mensagem]) => (
        <p className="aviso" role="status" key={documento}>
          {documentos.DOCUMENTOS[documento]?.nome ?? documento}: {mensagem}
        </p>
      ))}
    </div>
  );
}

function ChecklistDaEmpresa({ empresa, edital, lidas }) {
  const [marcados, setMarcados] = useState({});
  const [conta, setConta] = useState(undefined);
  const [erroAoGuardar, setErroAoGuardar] = useState(null);
  const [certidoes, setCertidoes] = useState(empresa.certidoes ?? {});

  // Só no navegador: a primeira tela sai sem marcação, até saber quem
  // entrou e onde as marcações moram.
  useEffect(() => {
    let ativo = true;

    minhaEmpresa.carregar({ fetch }).then((estado) => {
      if (!ativo) return;

      setConta(estado);
      setMarcados(minhaEmpresa.lerMarcados(estado, empresa.cnpj));
    });

    return () => {
      ativo = false;
    };
  }, [empresa.cnpj]);

  function marcar(chave, mudanca) {
    const proximos = {
      ...marcados,
      [chave]: { tem: false, validade: null, ...marcados[chave], ...mudanca },
    };

    setMarcados(proximos);
    setErroAoGuardar(null);
    minhaEmpresa
      .guardarOndeMora(conta, empresa.cnpj, proximos, { fetch })
      .catch(() =>
        setErroAoGuardar(
          "Não deu para guardar a última marcação no Shoyu. Confira a conexão e marque de novo.",
        ),
      );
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
          certidoes,
          prazo: edital.data_encerramento_proposta,
        })
      : null;

  return (
    <section className="bloco" aria-label="Checklist da empresa">
      <p className="eyebrow">Prontidão</p>
      <h2>Checklist da {empresa.razao_social}</h2>

      <ul className="verificacoes" aria-label="Conferido pelo CNPJ">
        {verificacoes.map((verificacao) => (
          <li key={verificacao.id} data-situacao={verificacao.situacao}>
            <span className="ic" aria-hidden="true"></span>
            <strong>{VERIFICACOES[verificacao.situacao]}:</strong>{" "}
            {verificacao.texto}
          </li>
        ))}
      </ul>

      {empresa.certidoesAutomaticas && (
        <ConsultaDeCertidoes
          cnpj={empresa.cnpj}
          onConsultadas={setCertidoes}
          sozinho={Boolean(empresa.consultarCertidoesSozinho)}
        />
      )}

      {checklist === null ? (
        <p className="fraco">
          Os documentos que faltam aparecem aqui assim que as exigências do
          edital forem lidas (acima).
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
                <h3>{nome}</h3>
                <ul className="itens-do-checklist">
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
          {erroAoGuardar && (
            <p className="aviso erro" role="alert">
              {erroAoGuardar}
            </p>
          )}
          <p className="fraco rodape">
            {minhaEmpresa.situacao(conta, empresa.cnpj) === "minha"
              ? "O que você marca fica guardado na sua conta e vale para os outros editais desta empresa."
              : "O que você marca fica só neste navegador e vale para os outros editais desta empresa."}{" "}
            As certidões precisam valer até o prazo da proposta.
          </p>
        </>
      )}
    </section>
  );
}

export default ChecklistDaEmpresa;
