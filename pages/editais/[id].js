import { useEffect, useState } from "react";
import Cabecalho from "components/Cabecalho.js";
import ChecklistDaEmpresa from "components/ChecklistDaEmpresa.js";
import Elegibilidade, { FaseNaOrigem } from "components/Elegibilidade.js";
import Logo from "components/Logo.js";
import ia from "infra/ia.js";
import infosimples from "infra/infosimples.js";
import certidoes from "models/certidoes.js";
import {
  cidadeUf,
  diaEHora,
  formatarPrazo,
  formatarQuantidade,
  formatarValor,
} from "models/apresentacao.js";
import { lerExigencias } from "models/cliente.js";
import edital from "models/edital.js";
import empresa from "models/empresa.js";
import exigencias from "models/exigencias.js";
import sancoes from "models/sancoes.js";
import sessao from "models/sessao.js";
import sessaoPublica from "models/sessao-publica.js";
import { CATEGORIAS } from "models/prontidao.js";

// Para onde levam o logo e o link de volta.
const VOLTA_DO_PAINEL = {
  href: "/app#oportunidades",
  texto: "Voltar para as Oportunidades",
};
const VOLTA_DA_BUSCA = { href: "/", texto: "Voltar para a busca" };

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
// empresa para o edital. A página é compartilhável (ADR 0001): quem entrou
// volta para as Oportunidades do painel; quem não entrou, para a busca.
export async function getServerSideProps({ params, query, req = {} }) {
  const encontrado = await edital.buscarPorId(params.id);

  if (encontrado === null) return { notFound: true };

  const { empresa: daEmpresa = null, cnpjDesconhecido = false } =
    await empresaDoChecklist(query?.cnpj);

  // No checklist, a leitura de uma versão antiga (sem o documento de cada
  // exigência) não serve: conta como não lida, e a página lê de novo.
  if (daEmpresa && encontrado.exigencias?.versao !== exigencias.VERSAO) {
    encontrado.exigencias = null;
  }

  const quem = await sessao.usuarioDaRequisicao(req);
  const logado = Boolean(quem);

  // O que o Shoyu leu na sessão pública, só para quem entrou e acompanha a
  // empresa (issue #70).
  let daSessaoPublica = null;

  if (quem) {
    try {
      daSessaoPublica = await sessaoPublica.doEdital(quem.id, encontrado.id);
    } catch (erro) {
      if (!(erro instanceof sessaoPublica.ErroSemEmpresaAcompanhada)) {
        throw erro;
      }
    }
  }

  return {
    props: {
      volta: logado ? VOLTA_DO_PAINEL : VOLTA_DA_BUSCA,
      logado,
      sessaoPublica: JSON.parse(JSON.stringify(daSessaoPublica)),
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

const ESTADOS_DA_PENDENCIA = {
  aberta: "Esperando a sua ordem, no aviso",
  enviando: "Enviando agora",
  enviada: "Enviado pelo Shoyu",
  vencida: "O prazo acabou sem o envio",
  falhou: "O envio parou no meio: confira na plataforma",
};

const NOMES_DAS_PENDENCIAS = {
  convocacao: "Convocação",
  recurso: "Intenção de recurso",
  resposta: "Resposta ao pregoeiro",
};

// O que o Shoyu leu na sessão pública do Compras.gov.br, logado como a
// empresa (issue #70): as convocações, as janelas de recurso, as mensagens
// do pregoeiro para a empresa que esperam resposta (#85) e o chat.
function SessaoPublica({ sessaoPublica }) {
  if (!sessaoPublica) return null;

  const { mensagens, pendencias } = sessaoPublica;

  if (mensagens.length === 0 && pendencias.length === 0) return null;

  return (
    <section className="bloco" aria-label="Sessão pública">
      <h2>Sessão pública</h2>
      <p>
        O que o Shoyu leu no Compras.gov.br, logado como a sua empresa. Ele só
        envia, anexa ou responde com a sua ordem, no aviso.
      </p>
      {pendencias.length > 0 && (
        <ul className="pendencias">
          {pendencias.map((pendencia) => (
            <li key={pendencia.id}>
              <b>
                {NOMES_DAS_PENDENCIAS[pendencia.tipo]}
                {pendencia.assunto || pendencia.mensagem
                  ? `: ${pendencia.assunto ?? pendencia.mensagem}`
                  : ""}
              </b>{" "}
              · {pendencia.prazo && `prazo ${diaEHora(pendencia.prazo)} · `}
              {ESTADOS_DA_PENDENCIA[pendencia.estado]}{" "}
              {pendencia.estado === "aberta" && (
                <a href="/app#avisos">Ver o aviso</a>
              )}
            </li>
          ))}
        </ul>
      )}
      {mensagens.length > 0 && (
        <ol className="chat-do-pregoeiro">
          {mensagens.map((mensagem, posicao) => (
            <li
              key={posicao}
              className={mensagem.para_a_empresa ? "para-a-empresa" : null}
            >
              <span className="meta">
                {mensagem.autor}
                {mensagem.enviada_em ? ` · ${mensagem.enviada_em}` : ""}
                {mensagem.para_a_empresa ? " · para a sua empresa" : ""}
              </span>
              <p>{mensagem.texto}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// Quem o PNCP diz que ganhou o item (só dos editais que estão em algum
// Funil: models/resultado-no-pncp.js). Cancelado aparece como cancelado.
function ResultadoDoItem({ resultados, fonte }) {
  if (!resultados?.length) return null;

  return (
    <div className="resultado-do-item">
      <p className="fraco">
        Resultado no{" "}
        <a href={fonte} target="_blank" rel="noopener noreferrer">
          PNCP
        </a>
      </p>
      <ul>
        {resultados.map((resultado, indice) => (
          <li
            key={indice}
            className={resultado.situacao === "cancelado" ? "cancelado" : null}
          >
            <b>{resultado.fornecedor ?? "Fornecedor não informado"}</b>
            {" · "}
            {formatarValor(resultado.valor_unitario_homologado)} por unidade
            {" · "}
            {formatarValor(resultado.valor_total_homologado)} no total
            {resultado.situacao === "cancelado" && (
              <span className="selo-cancelado"> Cancelado</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Item({ item, fonte }) {
  return (
    <li className="item">
      <h3>
        {item.numero_item}. {item.descricao}
      </h3>
      <dl className="ficha">
        <Dado nome="Quantidade">
          {formatarQuantidade(item.quantidade)}
          {item.unidade_medida ? ` ${item.unidade_medida}` : ""}
        </Dado>
        <Dado nome="Valor unitário">
          {formatarValor(item.valor_unitario_estimado)}
        </Dado>
        <Dado nome="Valor total">{formatarValor(item.valor_total)}</Dado>
      </dl>
      <ResultadoDoItem resultados={item.resultados} fonte={fonte} />
    </li>
  );
}

function conviteParaPlataforma(elegibilidade) {
  const status = elegibilidade?.status ?? null;

  return status === null || status === "aberto";
}

// Um par nome/valor da ficha (dt/dd), num cartão da grade.
function Dado({ nome, children }) {
  return (
    <div>
      <dt>{nome}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Onde e como enviar a proposta, montado em models/participacao.js com os
// dados do PNCP (sem IA).
function ComoParticipar({ edital }) {
  const como = edital.como_participar;
  const mostraConvite = conviteParaPlataforma(edital.elegibilidade);

  return (
    <section className="bloco" aria-label="Como participar">
      <h2>Como participar</h2>

      {como.aviso && (
        <p className="aviso" role="status">
          {como.aviso}
        </p>
      )}

      <dl className="ficha ficha-larga">
        <Dado nome="Onde enviar a proposta">
          {como.plataforma.nome && <strong>{como.plataforma.nome}. </strong>}
          {como.plataforma.como}
        </Dado>
        {edital.data_abertura_proposta && (
          <Dado nome="Recebe propostas a partir de">
            {formatarPrazo(edital.data_abertura_proposta)}
          </Dado>
        )}
        <Dado nome="Prazo da proposta">
          {formatarPrazo(edital.data_encerramento_proposta)}
        </Dado>
        {como.modalidade.explicacao && (
          <Dado nome="Modalidade">{como.modalidade.explicacao}</Dado>
        )}
        {como.disputa && <Dado nome="Disputa">{como.disputa.explicacao}</Dado>}
        {como.me_epp.length > 0 && (
          <Dado nome="ME e EPP">{como.me_epp.join(" ")}</Dado>
        )}
        {como.registro_de_precos && (
          <Dado nome="Registro de preços">{como.registro_de_precos}</Dado>
        )}
        {como.presencial && (
          <Dado nome="Por que é presencial">{como.presencial}</Dado>
        )}
      </dl>

      {mostraConvite && como.plataforma.link && (
        <p className="acoes">
          <a
            className="btn b2"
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

      <p className="fraco rodape">
        Os documentos exigidos (certidões, atestados, amostras) estão no edital,
        em Documentos.
      </p>
    </section>
  );
}

// Link para a página do PDF onde está o trecho. Dentro de ZIP não há link
// direto para o PDF, então fica só o número da página.
function LinkDaPagina({ arquivo, pagina }) {
  if (arquivo.no_zip) return <span className="fraco">(página {pagina})</span>;

  return (
    <a
      className="fraco"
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
            <h3>{nome}</h3>
            <ul className="exigencias">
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
      <p className="fraco rodape">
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
      setLidas(await lerExigencias(edital.id, { fetch }));
    } catch (falha) {
      setErro(falha?.explicacao ?? "Não conseguimos ler o edital agora.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    if (lerSozinho) ler();
    // Só ao abrir a página.
  }, []);

  return (
    <section className="bloco" aria-label="O que o edital exige">
      <h2>O que o edital exige</h2>

      {lidas === null && (
        <>
          <p>
            Documentos, certidões, atestados e amostras que a empresa precisa
            apresentar. A IA lê o edital e aponta a página de cada exigência.
          </p>
          <button
            className="btn b2"
            type="button"
            onClick={ler}
            disabled={carregando}
          >
            {carregando
              ? "Lendo o edital... pode levar um minuto"
              : "Ler as exigências com IA"}
          </button>
          {erro && (
            <p className="aviso" role="status">
              {erro}
            </p>
          )}
        </>
      )}

      {lidas?.situacao === "lidas" && <ListaDeExigencias lidas={lidas} />}

      {lidas && lidas.situacao !== "lidas" && (
        <p className="aviso" role="status">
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
  volta = VOLTA_DA_BUSCA,
  logado = false,
  sessaoPublica = null,
}) {
  // As exigências lidas valem para a seção delas e para o checklist: ler no
  // botão já atualiza os dois.
  const [lidas, setLidas] = useState(edital.exigencias ?? null);

  return (
    <>
      <Cabecalho titulo={`Shoyu · ${edital.objeto_compra}`} />
      <header className="topo">
        <Logo href={volta.href} />
        <a className="volta" href={volta.href}>
          ← {volta.texto}
        </a>
      </header>

      <main className="edital">
        <p className="eyebrow">
          edital no PNCP
          {edital.modalidade_nome ? ` · ${edital.modalidade_nome}` : ""}
        </p>
        <h1>{edital.objeto_compra}</h1>

        <section className="bloco" aria-label="Elegibilidade">
          <p className="eyebrow">Elegibilidade</p>
          {edital.elegibilidade ? (
            <Elegibilidade decisao={edital.elegibilidade} />
          ) : (
            <>
              <FaseNaOrigem origem={edital.fase_na_origem} />
              {encerrado ? (
                <p className="aviso" role="status">
                  Proposta encerrada: o prazo para enviar propostas já passou.
                </p>
              ) : (
                <p className="fraco">
                  Fora do escopo das regras de Elegibilidade do Shoyu: valem o
                  prazo e a situação informados no PNCP.
                </p>
              )}
            </>
          )}
        </section>

        <section className="bloco" aria-label="Dados do edital">
          <h2>Dados oficiais do PNCP</h2>
          <dl className="ficha">
            <Dado nome="Órgão">
              {edital.orgao_razao_social ?? "não informado"}
            </Dado>
            <Dado nome="Local">
              {cidadeUf(edital.unidade_municipio_nome, edital.unidade_uf_sigla)}
            </Dado>
            <Dado nome="Modalidade">
              {edital.modalidade_nome ?? "não informada"}
            </Dado>
            <Dado nome="Valor estimado">
              {formatarValor(edital.valor_total_estimado)}
            </Dado>
            <Dado nome="Prazo da proposta">
              {formatarPrazo(edital.data_encerramento_proposta)}
            </Dado>
          </dl>
          {edital.link_original && (
            <p className="acoes">
              <a
                className="btn b3"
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

        <SessaoPublica sessaoPublica={sessaoPublica} />

        {logado && !encerrado && (
          <section className="bloco" aria-label="Montar proposta">
            <h2>Montar proposta</h2>
            <p>
              A proposta de preço e as declarações já preenchidas com os dados
              da empresa, prontas para salvar em PDF, e os documentos da empresa
              num ZIP só.
            </p>
            <p className="acoes">
              <a className="btn b2" href={`/editais/${edital.id}/proposta`}>
                Montar proposta e declarações
              </a>
            </p>
          </section>
        )}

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
          <p className="aviso" role="status">
            Consulte este CNPJ na página inicial para ver o checklist de
            Prontidão da empresa neste edital.
          </p>
        )}

        <section className="bloco" aria-label="Itens">
          <h2>Itens ({edital.itens.length})</h2>
          {edital.itens.length > 0 ? (
            <ul className="itens">
              {edital.itens.map((item) => (
                <Item item={item} fonte={edital.link_pncp} key={item.id} />
              ))}
            </ul>
          ) : (
            <p className="fraco">Nenhum item informado no PNCP.</p>
          )}
        </section>

        <section className="bloco" aria-label="Documentos">
          <h2>Documentos ({edital.arquivos.length})</h2>
          {edital.arquivos.length > 0 ? (
            <ul className="arquivos">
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
                    <span className="fraco">
                      {" "}
                      ({documento.tipo_documento_nome})
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fraco">Nenhum documento publicado no PNCP.</p>
          )}
        </section>
      </main>
    </>
  );
}

export default DetalheDoEdital;
