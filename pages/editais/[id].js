import Head from "next/head";
import Link from "next/link";
import { useEffect, useState } from "react";
import ChecklistDaEmpresa from "components/ChecklistDaEmpresa.js";
import Elegibilidade, { FaseNaOrigem } from "components/Elegibilidade.js";
import ia from "infra/ia.js";
import infosimples from "infra/infosimples.js";
import certidoes from "models/certidoes.js";
import apresentacao from "models/apresentacao.js";
import edital from "models/edital.js";
import empresa from "models/empresa.js";
import exigencias from "models/exigencias.js";
import sancoes from "models/sancoes.js";
import { CATEGORIAS } from "models/categorias-de-exigencia.js";

// A empresa do ?cnpj=, para o checklist: só a já consultada na página
// inicial (o Shoyu não consulta a Receita daqui). Devolve { empresa } com
// os dados que o checklist usa, ou { cnpjDesconhecido: true }, ou {} sem
// CNPJ.
async function empresaDoChecklist(cnpj) {
  if (typeof cnpj !== "string" || cnpj === "") return {};

  let limpo;

  try {
    limpo = empresa.validarCnpj(cnpj);
  } catch (erro) {
    if (!(erro instanceof empresa.ErroCnpjInvalido)) throw erro;

    return { cnpjDesconhecido: true };
  }

  const encontrada = await empresa.buscarPorCnpj(limpo);

  if (encontrada === null) return { cnpjDesconhecido: true };

  return {
    empresa: {
      cnpj: encontrada.cnpj,
      razao_social: encontrada.razao_social,
      pode_licitar: encontrada.pode_licitar,
      situacao_cadastral_nome: encontrada.situacao_cadastral_nome,
      porte_id: encontrada.porte_id,
      ramos: encontrada.ramos,
      sancoes: await sancoes.daEmpresa(limpo),
      certidoes: await certidoes.daEmpresa(limpo),
      // O botão de consultar certidões só aparece com o token configurado.
      certidoesAutomaticas: infosimples.configurada(),
      // Falta certidão válida e a consulta não foi feita há pouco: o
      // checklist já consulta sozinho, sem esperar o clique.
      consultarCertidoesSozinho: (await certidoes.aConsultar(limpo)).length > 0,
    },
  };
}

// Busca o edital no banco ao montar a página. Edital inexistente vira a
// página 404 (pages/404.js). Com ?cnpj=, mostra também o checklist da
// empresa para o edital.
export async function getServerSideProps({ params, query }) {
  const encontrado = await edital.buscarPorId(params.id);

  if (encontrado === null) return { notFound: true };

  const { empresa: daEmpresa = null, cnpjDesconhecido = false } =
    await empresaDoChecklist(query?.cnpj);

  // No checklist, a leitura de uma versão antiga (sem o documento de cada
  // exigência) não serve: conta como não lida, e a página lê de novo.
  if (daEmpresa && encontrado.exigencias?.versao !== exigencias.VERSAO) {
    encontrado.exigencias = null;
  }

  return {
    props: {
      empresa: daEmpresa,
      cnpjDesconhecido,
      // Quem abriu o checklist quer saber o que falta: a página já lê as
      // exigências, sem esperar o clique. Sem CNPJ, fica o botão.
      lerSozinho:
        daEmpresa !== null && !encontrado.exigencias && ia.configurada(),
      // As datas viram texto: as props precisam ser JSON.
      edital: JSON.parse(JSON.stringify(encontrado)),
      encerrado:
        edital.situacaoDoPrazo({
          dataEncerramentoProposta: encontrado.data_encerramento_proposta,
        }) === "encerrado",
    },
  };
}

function Item({ item }) {
  return (
    <li className="cartao">
      <h3>
        {item.numero_item}. {item.descricao}
      </h3>
      <dl className="dados">
        <dt>Quantidade</dt>
        <dd>
          {apresentacao.formatarQuantidade(item.quantidade)}
          {item.unidade_medida ? ` ${item.unidade_medida}` : ""}
        </dd>
        <dt>Valor unitário</dt>
        <dd>{apresentacao.formatarValor(item.valor_unitario_estimado)}</dd>
        <dt>Valor total</dt>
        <dd>{apresentacao.formatarValor(item.valor_total)}</dd>
      </dl>
    </li>
  );
}

function conviteParaPlataforma(elegibilidade) {
  const status = elegibilidade?.status ?? null;

  return status === null || status === "aberto";
}

// Onde e como enviar a proposta, montado em models/participacao.js com os
// dados do PNCP (sem IA).
function ComoParticipar({ edital }) {
  const como = edital.como_participar;
  const mostraConvite = conviteParaPlataforma(edital.elegibilidade);

  return (
    <section className="cartao" aria-label="Como participar">
      <h2 style={{ fontSize: "1.1rem", marginTop: 0 }}>Como participar</h2>

      {como.aviso && (
        <p className="mensagem mensagem-alerta" role="status">
          {como.aviso}
        </p>
      )}

      <dl className="dados">
        <dt>Onde enviar a proposta</dt>
        <dd>
          {como.plataforma.nome && <strong>{como.plataforma.nome}. </strong>}
          {como.plataforma.como}
        </dd>
        {edital.data_abertura_proposta && (
          <>
            <dt>Recebe propostas a partir de</dt>
            <dd>{apresentacao.formatarPrazo(edital.data_abertura_proposta)}</dd>
          </>
        )}
        <dt>Prazo da proposta</dt>
        <dd>{apresentacao.formatarPrazo(edital.data_encerramento_proposta)}</dd>
        {como.modalidade.explicacao && (
          <>
            <dt>Modalidade</dt>
            <dd>{como.modalidade.explicacao}</dd>
          </>
        )}
        {como.disputa && (
          <>
            <dt>Disputa</dt>
            <dd>{como.disputa.explicacao}</dd>
          </>
        )}
        {como.me_epp.length > 0 && (
          <>
            <dt>ME e EPP</dt>
            <dd>{como.me_epp.join(" ")}</dd>
          </>
        )}
        {como.registro_de_precos && (
          <>
            <dt>Registro de preços</dt>
            <dd>{como.registro_de_precos}</dd>
          </>
        )}
        {como.presencial && (
          <>
            <dt>Por que é presencial</dt>
            <dd>{como.presencial}</dd>
          </>
        )}
      </dl>

      {mostraConvite && como.plataforma.link && (
        <p style={{ margin: "16px 0 0" }}>
          <a
            className="botao"
            href={como.plataforma.link}
            target="_blank"
            rel="noopener noreferrer"
          >
            {como.plataforma.nome
              ? `Ir para ${como.plataforma.nome}`
              : "Abrir o site indicado"}
          </a>
        </p>
      )}

      <p className="suave" style={{ margin: "16px 0 0" }}>
        Os documentos exigidos (certidões, atestados, amostras) estão no edital,
        em Documentos.
      </p>
    </section>
  );
}

// Link para a página do PDF onde está o trecho. Dentro de ZIP não há link
// direto para o PDF, então fica só o número da página.
function LinkDaPagina({ arquivo, pagina }) {
  if (arquivo.no_zip) return <span className="suave">(página {pagina})</span>;

  return (
    <a
      className="suave"
      href={`${arquivo.url}#page=${pagina}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      (página {pagina})
    </a>
  );
}

// "do arquivo X" ou "dos arquivos X e Y": de onde saíram as exigências
// (a leitura junta as do edital, do TR e do aviso).
function nomesDosArquivos(lidas) {
  // Pelo URL: do ZIP, o nome que vale é o do PDF lido dentro dele.
  const porUrl = new Map([
    [lidas.arquivo.url, lidas.arquivo.no_zip ?? lidas.arquivo.titulo],
  ]);

  for (const { arquivo } of lidas.exigencias) {
    if (arquivo && !porUrl.has(arquivo.url)) {
      porUrl.set(arquivo.url, arquivo.titulo);
    }
  }

  const nomes = [...porUrl.values()];

  if (nomes.length === 1) return `do arquivo ${nomes[0]}`;

  return `dos arquivos ${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}`;
}

function ListaDeExigencias({ lidas }) {
  return (
    <>
      {Object.entries(CATEGORIAS).map(([categoria, nome]) => {
        const daCategoria = lidas.exigencias.filter(
          (exigencia) => exigencia.categoria === categoria,
        );

        if (daCategoria.length === 0) return null;

        return (
          <div key={categoria}>
            <h3 style={{ fontSize: "1rem" }}>{nome}</h3>
            <ul style={{ paddingLeft: 20 }}>
              {daCategoria.map((exigencia) => (
                <li key={exigencia.trecho} title={exigencia.trecho}>
                  {exigencia.descricao}{" "}
                  <LinkDaPagina
                    arquivo={exigencia.arquivo ?? lidas.arquivo}
                    pagina={exigencia.pagina}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <p className="suave" style={{ margin: "16px 0 0" }}>
        Lido por IA {nomesDosArquivos(lidas)}. Cada item aponta o trecho de onde
        saiu, mas confira no edital antes de enviar a proposta.
      </p>
    </>
  );
}

// O que o edital exige da empresa, lido do arquivo principal com IA
// (models/exigencias.js). Só lê quando a pessoa pede: a leitura baixa o
// arquivo e gasta a IA.
function Exigencias({ edital, lidas, setLidas, lerSozinho }) {
  // Lendo sozinho, a página já sai do servidor dizendo que está lendo.
  const [carregando, setCarregando] = useState(lerSozinho);
  const [erro, setErro] = useState(null);

  async function ler() {
    setCarregando(true);
    setErro(null);

    try {
      const resposta = await fetch(`/api/v1/editais/${edital.id}/exigencias`, {
        method: "POST",
      });
      const corpo = await resposta.json().catch(() => null);

      if (resposta.ok) setLidas(corpo);
      else setErro(corpo?.erro ?? "Não conseguimos ler o edital agora.");
    } catch {
      setErro("Não conseguimos ler o edital agora.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (lerSozinho) ler();
    // Só ao abrir a página.
  }, []);

  return (
    <section className="cartao" aria-label="O que o edital exige">
      <h2 style={{ fontSize: "1.1rem", marginTop: 0 }}>O que o edital exige</h2>

      {lidas === null && (
        <>
          <p>
            Documentos, certidões, atestados e amostras que a empresa precisa
            apresentar. A IA lê o edital e aponta a página de cada exigência.
          </p>
          <button
            className="botao"
            type="button"
            onClick={ler}
            disabled={carregando}
          >
            {carregando
              ? "Lendo o edital... pode levar um minuto"
              : "Ler as exigências com IA"}
          </button>
          {erro && (
            <p className="mensagem mensagem-alerta" role="status">
              {erro}
            </p>
          )}
        </>
      )}

      {lidas?.situacao === "lidas" && <ListaDeExigencias lidas={lidas} />}

      {lidas && lidas.situacao !== "lidas" && (
        <p className="mensagem mensagem-alerta" role="status">
          {lidas.mensagem}
        </p>
      )}
    </section>
  );
}

function DetalheDoEdital({
  edital,
  encerrado,
  empresa,
  cnpjDesconhecido,
  lerSozinho = false,
}) {
  // As exigências lidas valem para a seção delas e para o checklist: ler no
  // botão já atualiza os dois.
  const [lidas, setLidas] = useState(edital.exigencias ?? null);

  return (
    <main className="pagina">
      <Head>
        <title>{`${edital.objeto_compra} - Shoyu`}</title>
      </Head>

      <Link className="voltar" href="/">
        Voltar para a busca
      </Link>

      {edital.elegibilidade ? (
        <section className="cartao" style={{ marginTop: 16 }}>
          <Elegibilidade decisao={edital.elegibilidade} />
        </section>
      ) : (
        <FaseNaOrigem origem={edital.fase_na_origem} />
      )}
      {!edital.elegibilidade && encerrado && (
        <p className="mensagem mensagem-alerta" role="status">
          Proposta encerrada: o prazo para enviar propostas já passou.
        </p>
      )}

      <section className="cartao">
        <h1 style={{ fontSize: "1.25rem", marginTop: 0 }}>
          {edital.objeto_compra}
        </h1>
        <dl className="dados">
          <dt>Órgão</dt>
          <dd>{edital.orgao_razao_social ?? "não informado"}</dd>
          <dt>Local</dt>
          <dd>
            {apresentacao.cidadeUf(
              edital.unidade_municipio_nome,
              edital.unidade_uf_sigla,
            )}
          </dd>
          <dt>Modalidade</dt>
          <dd>{edital.modalidade_nome ?? "não informada"}</dd>
          <dt>Valor estimado</dt>
          <dd>{apresentacao.formatarValor(edital.valor_total_estimado)}</dd>
          <dt>Prazo da proposta</dt>
          <dd>
            {apresentacao.formatarPrazo(edital.data_encerramento_proposta)}
          </dd>
        </dl>
        {edital.link_original && (
          <p style={{ margin: "16px 0 0" }}>
            <a
              className="botao"
              href={edital.link_original}
              target="_blank"
              rel="noopener noreferrer"
            >
              Ver no PNCP / site do órgão
            </a>
          </p>
        )}
      </section>

      <ComoParticipar edital={edital} />

      <Exigencias
        edital={edital}
        lidas={lidas}
        setLidas={setLidas}
        lerSozinho={lerSozinho}
      />

      {empresa && (
        <ChecklistDaEmpresa empresa={empresa} edital={edital} lidas={lidas} />
      )}

      {cnpjDesconhecido && (
        <p className="mensagem mensagem-alerta" role="status">
          Consulte este CNPJ na página inicial para ver o checklist da empresa
          neste edital.
        </p>
      )}

      <section aria-label="Itens">
        <h2 style={{ fontSize: "1.1rem" }}>Itens ({edital.itens.length})</h2>
        {edital.itens.length > 0 ? (
          <ul className="lista">
            {edital.itens.map((item) => (
              <Item item={item} key={item.id} />
            ))}
          </ul>
        ) : (
          <p className="suave">Nenhum item informado no PNCP.</p>
        )}
      </section>

      <section aria-label="Documentos">
        <h2 style={{ fontSize: "1.1rem" }}>
          Documentos ({edital.arquivos.length})
        </h2>
        {edital.arquivos.length > 0 ? (
          <ul className="cartao" style={{ paddingLeft: 32 }}>
            {edital.arquivos.map((documento) => (
              <li key={documento.id}>
                <a
                  href={documento.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {documento.titulo}
                </a>
                {documento.tipo_documento_nome && (
                  <span className="suave">
                    {" "}
                    ({documento.tipo_documento_nome})
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="suave">Nenhum documento publicado no PNCP.</p>
        )}
      </section>
    </main>
  );
}

export default DetalheDoEdital;
