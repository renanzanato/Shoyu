import { useEffect, useRef, useState } from "react";
import Cabecalho from "components/Cabecalho.js";
import Logo from "components/Logo.js";
import {
  cidadeUf,
  formatarCnpj,
  formatarQuantidade,
  formatarValor,
  lerValor,
} from "models/apresentacao.js";
import {
  aprovarProposta,
  baixarKit,
  guardarRascunhoDaProposta,
  mudarPisoNaDisputa,
} from "models/cliente.js";
import PreparacaoDeLance from "components/PreparacaoDeLance.js";

// Preparacao de lance exposta pelo componente PreparacaoDeLance (#162).
import configuracoesDaEmpresa from "models/configuracoes-da-empresa.js";
import { formatarCpf } from "models/cpf.js";
import { declaracoes } from "models/declaracoes.js";
import disputaModel from "models/disputa.js";
import edital from "models/edital.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import { ehMeEpp } from "models/prontidao.js";
import rascunhoDaProposta from "models/rascunho-da-proposta.js";
import sessao from "models/sessao.js";

// /editais/<id>/proposta: a proposta de preço e as declarações do edital,
// já preenchidas com os dados da empresa de quem entrou. A pessoa digita os
// preços e o que falta e salva em PDF pelo navegador (imprimir). O ZIP com
// os documentos da empresa vem de /api/v1/minha-empresa/kit. Endereço,
// representante e banco vêm das Configurações da Empresa (issue #53), e a
// pessoa ainda pode mudar nesta proposta. O que se edita fica no rascunho
// da Proposta (issue #57), no servidor: reabrir a página, em outro
// navegador também, traz tudo de volta. O "aprovo" (issue #88) vale para a
// versão que está na tela; o que mudar depois, ou o edital retificado no
// PNCP, pede um novo. O Piso de cada item (issue #89) entra na versão
// aprovada e fica só na tela: nunca sai na Proposta impressa.

const VALIDADE_DA_PROPOSTA_EM_DIAS = 60;

const DATA_POR_EXTENSO = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

export async function getServerSideProps({ params, req }) {
  const usuario = await sessao.usuarioDaRequisicao(req);

  if (!usuario) {
    return { redirect: { destination: "/entrar", permanent: false } };
  }

  const { empresa } = await empresaDoUsuario.consultar(usuario.id);

  if (!empresa) {
    return { redirect: { destination: "/app#inicio", permanent: false } };
  }

  const encontrado = await edital.buscarPorId(params.id);

  if (encontrado === null) return { notFound: true };

  const configuracoes = await configuracoesDaEmpresa.consultar(usuario.id);
  // Os lances na fase de disputa (issue #93), ou null.
  const disputa = await disputaModel.doEdital(usuario.id, encontrado.id);
  const rascunho = await rascunhoDaProposta.consultar(
    usuario.id,
    encontrado.id,
  );

  return {
    props: JSON.parse(
      JSON.stringify({
        edital: {
          id: encontrado.id,
          objeto_compra: encontrado.objeto_compra,
          orgao_razao_social: encontrado.orgao_razao_social,
          unidade_nome: encontrado.unidade_nome ?? null,
          numero_compra: encontrado.numero_compra,
          ano_compra: encontrado.ano_compra,
          processo: encontrado.processo,
          modalidade_nome: encontrado.modalidade_nome,
          itens: encontrado.itens ?? [],
          // A versão no PNCP com que a página abriu, para o "aprovo".
          versao_no_pncp: encontrado.data_atualizacao_global ?? null,
        },
        empresa: {
          cnpj: empresa.cnpj,
          razao_social: empresa.razao_social,
          municipio_nome: empresa.municipio_nome,
          uf_sigla: empresa.uf_sigla,
          me_epp: ehMeEpp(empresa),
        },
        preenchido: preenchimento(configuracoes),
        rascunho,
        disputa,
        hoje: DATA_POR_EXTENSO.format(new Date()),
      }),
    ),
  };
}

// O que as Configurações da Empresa preenchem na proposta, como sai no
// papel. Campo sem configuração fica em branco ("").
function preenchimento(configuracoes) {
  const { endereco, representante, banco } = configuracoes ?? {};
  const cep = endereco?.cep?.replace(/^(\d{5})(\d{3})$/, "CEP $1-$2");
  const numeroECompl = [endereco?.numero, endereco?.complemento]
    .filter(Boolean)
    .join(", ");

  return {
    endereco: [endereco?.logradouro, numeroECompl, endereco?.bairro, cep]
      .filter(Boolean)
      .join(", "),
    representante: representante?.nome ?? "",
    cpf: formatarCpf(representante?.cpf),
    banco: banco?.banco
      ? `Banco ${banco.banco}, agência ${banco.agencia}, conta ${banco.conta}`
      : "",
  };
}

// O total do item: preço vezes quantidade. null sem preço ou sem
// quantidade (o PNCP nem sempre informa).
function totalDoItem(item, precoDigitado) {
  const preco = lerValor(precoDigitado);
  const quantidade = item.quantidade === null ? null : Number(item.quantidade);

  if (preco === null || quantidade === null || !Number.isFinite(quantidade)) {
    return null;
  }

  return preco * quantidade;
}

// "1.234" vira "R$ 1.234,00" ao sair do campo (e assim sai no PDF). O que
// não dá para ler como valor fica como foi digitado.
function precoFormatado(texto) {
  const valor = lerValor(texto);

  return valor === null ? texto : formatarValor(valor);
}

// Campo que a pessoa preenche. Com `aoMudar`, o valor vai para o rascunho;
// sem, fica só nesta página. Na impressão, vira texto.
function Campo({
  rotulo,
  rotuloAcessivel = rotulo,
  largo = false,
  valor,
  aoMudar,
}) {
  return (
    <input
      className={largo ? "campo campo-largo" : "campo"}
      type="text"
      placeholder={rotulo}
      aria-label={rotuloAcessivel}
      {...(aoMudar
        ? {
            value: valor ?? "",
            onChange: (evento) => aoMudar(evento.target.value),
          }
        : {})}
    />
  );
}

// O valor em reais de um item (o preço ou o Piso): formata ao sair do
// campo.
function CampoDeValor({ rotuloAcessivel, valor, aoMudar }) {
  return (
    <input
      className="campo campo-preco"
      type="text"
      inputMode="decimal"
      placeholder="R$ 0,00"
      aria-label={rotuloAcessivel}
      value={valor ?? ""}
      onChange={(evento) => aoMudar(evento.target.value)}
      onBlur={(evento) => aoMudar(precoFormatado(evento.target.value))}
    />
  );
}

function referenciaDoEdital(edital) {
  const partes = [];

  if (edital.modalidade_nome) partes.push(edital.modalidade_nome);
  if (edital.numero_compra) {
    partes.push(
      `nº ${edital.numero_compra}${edital.ano_compra ? `/${edital.ano_compra}` : ""}`,
    );
  }
  if (edital.processo) partes.push(`processo ${edital.processo}`);

  return partes.join(", ");
}

// "Ao(À) ÓRGÃO — Pregão Eletrônico, nº 12/2026", no topo de cada folha.
function Destinatario({ edital, className }) {
  const referencia = referenciaDoEdital(edital);

  return (
    <p className={className}>
      Ao(À) {edital.orgao_razao_social ?? "órgão"}
      {referencia && <> — {referencia}</>}.
    </p>
  );
}

function Identificacao({ empresa, dados, mudarDado }) {
  return (
    <dl className="ficha ficha-larga">
      <div>
        <dt>Razão social</dt>
        <dd>{empresa.razao_social}</dd>
      </div>
      <div>
        <dt>CNPJ</dt>
        <dd>{formatarCnpj(empresa.cnpj)}</dd>
      </div>
      <div>
        <dt>Endereço</dt>
        <dd>
          <Campo
            rotulo="Rua, número, bairro, CEP"
            largo
            valor={dados.endereco}
            aoMudar={mudarDado("endereco")}
          />{" "}
          {cidadeUf(empresa.municipio_nome, empresa.uf_sigla)}
        </dd>
      </div>
      <div>
        <dt>Contato</dt>
        <dd>
          <Campo
            rotulo="E-mail"
            valor={dados.email}
            aoMudar={mudarDado("email")}
          />{" "}
          <Campo
            rotulo="Telefone"
            valor={dados.telefone}
            aoMudar={mudarDado("telefone")}
          />
        </dd>
      </div>
      <div>
        <dt>Representante legal</dt>
        <dd>
          <Campo
            rotulo="Nome"
            largo
            valor={dados.representante}
            aoMudar={mudarDado("representante")}
          />{" "}
          <Campo rotulo="CPF" valor={dados.cpf} aoMudar={mudarDado("cpf")} />
        </dd>
      </div>
    </dl>
  );
}

function Assinatura({ empresa, hoje }) {
  return (
    <div className="assinatura">
      <p>
        {empresa.municipio_nome ?? <Campo rotulo="Cidade" />}, {hoje}.
      </p>
      <p className="linha-de-assinatura">
        {empresa.razao_social}
        <br />
        Representante legal
      </p>
    </div>
  );
}

function PropostaDePreco({
  edital,
  empresa,
  hoje,
  itens,
  mudarItem,
  dados,
  mudarDado,
}) {
  const precos = Object.fromEntries(
    edital.itens.map((item) => [item.id, itens[item.numero_item]?.preco]),
  );
  const totais = edital.itens.map((item) => totalDoItem(item, precos[item.id]));
  const total = totais.reduce((soma, valor) => soma + (valor ?? 0), 0);
  // Preço digitado num item sem quantidade: não entra no total.
  const semQuantidade = edital.itens.filter(
    (item, indice) =>
      totais[indice] === null &&
      lerValor(precos[item.id]) !== null &&
      item.quantidade === null,
  );

  return (
    <section className="bloco folha" aria-label="Proposta de preço">
      <h2>Proposta de preço</h2>
      <Destinatario edital={edital} />
      <p>
        <strong>Objeto:</strong> {edital.objeto_compra}
      </p>

      <Identificacao empresa={empresa} dados={dados} mudarDado={mudarDado} />

      {edital.itens.length > 0 ? (
        <div className="tabela-rola">
          <table className="tabela-proposta">
            <thead>
              <tr>
                <th>Item</th>
                <th>Descrição</th>
                <th>Qtd.</th>
                <th className="so-na-tela">Estimado (un.)</th>
                <th>Preço unitário</th>
                <th className="so-na-tela">Piso</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {edital.itens.map((item, indice) => {
                const numero = item.numero_item;
                // Item sem preço (ou com zero) fica fora da Proposta impressa.
                const cotado = lerValor(precos[item.id]) > 0;

                return (
                  <tr
                    key={item.id}
                    className={cotado ? undefined : "so-na-tela"}
                  >
                    <td>{numero}</td>
                    <td>
                      {item.descricao}
                      <Campo
                        rotulo="Marca / modelo"
                        rotuloAcessivel={`Marca / modelo do item ${numero}`}
                        valor={itens[numero]?.marca}
                        aoMudar={(marca) => mudarItem(numero, { marca })}
                      />
                    </td>
                    <td>
                      {formatarQuantidade(item.quantidade)}
                      {item.unidade_medida ? ` ${item.unidade_medida}` : ""}
                    </td>
                    <td className="so-na-tela">
                      {formatarValor(item.valor_unitario_estimado)}
                    </td>
                    <td>
                      <CampoDeValor
                        rotuloAcessivel={`Preço unitário do item ${numero}`}
                        valor={precos[item.id]}
                        aoMudar={(preco) => mudarItem(numero, { preco })}
                      />
                    </td>
                    <td className="so-na-tela">
                      <CampoDeValor
                        rotuloAcessivel={`Piso do item ${numero}`}
                        valor={itens[numero]?.piso}
                        aoMudar={(piso) => mudarItem(numero, { piso })}
                      />
                    </td>
                    <td>
                      {totais[indice] === null
                        ? "—"
                        : formatarValor(totais[indice])}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Valor total da proposta</td>
                <td className="so-na-tela" />
                <td />
                <td className="so-na-tela" />
                <td>
                  <strong>{formatarValor(total)}</strong>
                </td>
              </tr>
            </tfoot>
          </table>
          {semQuantidade.length > 0 && (
            <p className="aviso so-na-tela" role="status">
              O PNCP não informou a quantidade{" "}
              {semQuantidade.length === 1 ? "do item" : "dos itens"}{" "}
              {semQuantidade.map((item) => item.numero_item).join(", ")}: o
              preço não entra no total. Confira a quantidade no edital.
            </p>
          )}
        </div>
      ) : (
        <p className="aviso" role="status">
          O PNCP não informou os itens deste edital. Preencha os itens e preços
          conforme o modelo do edital.
        </p>
      )}

      <ul className="condicoes">
        <li>
          Validade da proposta: {VALIDADE_DA_PROPOSTA_EM_DIAS} dias a contar da
          data de abertura da sessão.
        </li>
        <li>
          Prazo de entrega ou execução: conforme o edital e o termo de
          referência.
        </li>
        <li>
          Nos preços estão incluídos todos os custos, tributos, encargos
          sociais, trabalhistas e previdenciários, fretes e demais despesas.
        </li>
        <li>
          Dados bancários:{" "}
          <Campo
            rotulo="Banco, agência e conta"
            largo
            valor={dados.banco}
            aoMudar={mudarDado("banco")}
          />
        </li>
      </ul>

      <Assinatura empresa={empresa} hoje={hoje} />
    </section>
  );
}

function Declaracoes({ edital, empresa, hoje }) {
  return (
    <>
      {declaracoes(empresa).map((declaracao) => (
        <section
          className="bloco folha"
          aria-label={declaracao.titulo}
          key={declaracao.titulo}
        >
          <h2>{declaracao.titulo}</h2>
          <Destinatario edital={edital} className="fraco" />
          <p>
            <strong>{empresa.razao_social}</strong>, inscrita no CNPJ sob o nº{" "}
            {formatarCnpj(empresa.cnpj)}, por seu representante legal,{" "}
            {declaracao.texto}
          </p>
          <Assinatura empresa={empresa} hoje={hoje} />
        </section>
      ))}
    </>
  );
}

// Baixa o ZIP pelo fetch, para mostrar a mensagem da API quando não dá
// (sem documento guardado, sem empresa) em vez de salvar o erro como arquivo.
function BaixarKit({ cnpj }) {
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState(null);

  async function baixar() {
    setBaixando(true);
    setErro(null);

    try {
      const zip = await baixarKit({ fetch });
      const link = document.createElement("a");

      link.href = URL.createObjectURL(zip);
      link.download = `documentos-${cnpj}.zip`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (falha) {
      setErro(
        falha?.explicacao ??
          "Não conseguimos montar o ZIP agora. Tente de novo.",
      );
    } finally {
      setBaixando(false);
    }
  }

  return (
    <>
      <button
        className="btn b3"
        type="button"
        onClick={baixar}
        disabled={baixando}
      >
        {baixando ? "Montando o ZIP..." : "Baixar documentos da empresa (ZIP)"}
      </button>
      {erro && (
        <p className="aviso" role="status">
          {erro}
        </p>
      )}
    </>
  );
}

const DADOS_EM_BRANCO = {
  endereco: "",
  email: "",
  telefone: "",
  representante: "",
  cpf: "",
  banco: "",
};

// Como a página começa: o rascunho guardado ou, sem ele, as Configurações.
// itens: { [numero_item]: { preco (como se lê), marca } }.
function inicioDoRascunho(rascunho, preenchido) {
  if (!rascunho) {
    return { itens: {}, dados: { ...DADOS_EM_BRANCO, ...preenchido } };
  }

  return {
    itens: Object.fromEntries(
      rascunho.itens.map((item) => [
        item.numero_item,
        {
          preco: item.preco === null ? "" : formatarValor(item.preco),
          marca: item.marca ?? "",
          piso: item.piso === null ? "" : formatarValor(item.piso),
        },
      ]),
    ),
    dados: Object.fromEntries(
      Object.keys(DADOS_EM_BRANCO).map((campo) => [
        campo,
        rascunho.dados[campo] ?? "",
      ]),
    ),
  };
}

const ESPERA_PARA_GUARDAR_EM_MS = 800;

const DATA_E_HORA = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

// O rascunho como a API recebe.
function paraEnviar(rascunho) {
  return {
    itens: Object.entries(rascunho.itens).map(([numero, item]) => ({
      numero_item: Number(numero),
      ...item,
    })),
    dados: rascunho.dados,
  };
}

// Guarda o rascunho no servidor um pouco depois da última mudança. O
// servidor confere (item, preço, ME/EPP, prazo) e devolve o motivo. Uma
// gravação espera a anterior: fora de ordem, a mais velha valeria. O
// "aprovo" entra na mesma fila e leva o que está na tela.
function useRascunho(
  { id: editalId, versao_no_pncp },
  inicio,
  aprovacaoInicial,
  envioInicial,
) {
  const [rascunho, setRascunho] = useState(inicio);
  const [envio, setEnvio] = useState(envioInicial);
  const [situacao, setSituacao] = useState(null);
  const [aprovacao, setAprovacao] = useState(aprovacaoInicial);
  const [aprovando, setAprovando] = useState(false);
  const mudou = useRef(false);
  const fila = useRef(Promise.resolve());
  const naTela = useRef(rascunho);

  useEffect(() => {
    naTela.current = rascunho;
  }, [rascunho]);

  useEffect(() => {
    if (!mudou.current) return undefined;

    const espera = setTimeout(() => {
      fila.current = fila.current.then(() => guardar(rascunho));
    }, ESPERA_PARA_GUARDAR_EM_MS);

    async function guardar(atual) {
      setSituacao({ texto: "Guardando o rascunho..." });

      try {
        const resposta = await guardarRascunhoDaProposta(
          editalId,
          paraEnviar(atual),
          { fetch },
        );
        setAprovacao(resposta.rascunho.aprovacao);
        setSituacao({ texto: "Rascunho guardado" });
      } catch (erro) {
        setSituacao({
          erro:
            erro?.explicacao ??
            "Não deu para guardar o rascunho. Confira a conexão.",
        });
      }
    }

    return () => clearTimeout(espera);
  }, [editalId, rascunho]);

  // Mudou na tela: a Aprovação deixa de valer já, sem esperar a gravação
  // (que pode ser recusada). A resposta do servidor diz o que mudou.
  function marcarMudanca() {
    mudou.current = true;
    setAprovacao((atual) =>
      atual?.aprovada ? { ...atual, aprovada: false, mudancas: [] } : atual,
    );
  }

  function mudarItem(numero, mudanca) {
    marcarMudanca();
    setRascunho((atual) => ({
      ...atual,
      itens: {
        ...atual.itens,
        [numero]: {
          preco: "",
          marca: "",
          piso: "",
          ...atual.itens[numero],
          ...mudanca,
        },
      },
    }));
  }

  function mudarDado(campo) {
    return (valor) => {
      marcarMudanca();
      setRascunho((atual) => ({
        ...atual,
        dados: { ...atual.dados, [campo]: valor },
      }));
    };
  }

  function aprovar() {
    setAprovando(true);
    fila.current = fila.current.then(async () => {
      try {
        const resposta = await aprovarProposta(
          editalId,
          {
            ...paraEnviar(naTela.current),
            versao_do_edital: versao_no_pncp,
          },
          { fetch },
        );
        setAprovacao(resposta.rascunho.aprovacao);
        setEnvio(resposta.rascunho.envio ?? null);
        setSituacao({ texto: "Rascunho guardado" });
      } catch (erro) {
        setSituacao({
          erro:
            erro?.explicacao ??
            "Não deu para aprovar a proposta. Confira a conexão.",
        });
      } finally {
        setAprovando(false);
      }
    });
  }

  return {
    ...rascunho,
    situacao,
    mudarItem,
    mudarDado,
    aprovacao,
    aprovando,
    aprovar,
    envio,
  };
}

// Os itens cotados sem Piso: o Shoyu não dá lance automático neles.
function semLanceAutomatico(edital, itens) {
  return edital.itens
    .map((item) => item.numero_item)
    .filter(
      (numero) =>
        lerValor(itens[numero]?.preco) > 0 &&
        !(lerValor(itens[numero]?.piso) > 0),
    );
}

// Se a versão na tela está aprovada, ou o que mudou desde o "aprovo".
function Aprovacao({ aprovacao, aprovando, aprovar, semPiso }) {
  const aprovada = aprovacao?.aprovada === true;
  let texto = "A proposta ainda não foi aprovada.";

  if (aprovada) {
    texto = `Proposta aprovada em ${DATA_E_HORA.format(new Date(aprovacao.aprovado_em))}.`;
  } else if (aprovacao?.mudancas.length > 0) {
    texto = `A proposta mudou desde a Aprovação (${aprovacao.mudancas.join(", ")}). Aprove de novo.`;
  } else if (aprovacao) {
    texto = "A proposta mudou desde a Aprovação. Aprove de novo.";
  }

  return (
    <div className="acoes" role="group" aria-label="Aprovação">
      <p className={aprovada ? undefined : "aviso"} aria-live="polite">
        {texto}
      </p>
      {semPiso.length > 0 && (
        <p className="fraco">
          Sem lance automático (sem Piso):{" "}
          {semPiso.length === 1 ? "item" : "itens"} {semPiso.join(", ")}.
        </p>
      )}
      <button
        className="btn b2"
        type="button"
        onClick={aprovar}
        disabled={aprovada || aprovando}
      >
        {aprovando ? "Aprovando..." : "Aprovo esta proposta"}
      </button>
    </div>
  );
}

// O envio pelo Shoyu no Compras.gov.br (issue #90), depois do "aprovo":
// enviada (com o comprovante), falhou ou não enviada (com o motivo). Sem
// envio, nada: é o envio guiado.
function Envio({ envio }) {
  if (!envio) return null;

  const enviada = envio.estado === "enviada";

  return (
    <div role="status" aria-label="Envio da proposta">
      <p className={enviada ? undefined : "aviso"}>
        {envio.mensagem}
        {enviada &&
          envio.enviado_em &&
          ` Em ${DATA_E_HORA.format(new Date(envio.enviado_em))}.`}
      </p>
      {enviada && envio.desatualizada && (
        <p className="aviso">
          A plataforma ficou com uma versão anterior: a sessão já tinha aberto
          quando você aprovou a nova.
        </p>
      )}
      {enviada && envio.comprovante && (
        <p className="fraco">
          Comprovante da plataforma: {envio.comprovante} A tela fica no
          histórico, na aba <a href="/app#acesso">Acesso</a>.
        </p>
      )}
    </div>
  );
}

// A disputa (issue #93): o melhor lance, o lance e a posição da empresa em
// cada item, como o Shoyu leu na sessão pública, e o Piso, que a pessoa
// muda e o Shoyu troca na hora como valor final mínimo do lance automático.
// O Shoyu nunca dá lance: quem dá é a plataforma, até o Piso.
function Disputa({ editalId, inicio }) {
  const [disputa, setDisputa] = useState(inicio);
  const [pisos, setPisos] = useState({});
  const [mudando, setMudando] = useState(null);
  const [situacao, setSituacao] = useState(null);

  if (!disputa) return null;

  async function mudar(numero) {
    setMudando(numero);
    setSituacao(null);

    try {
      const resposta = await mudarPisoNaDisputa(
        editalId,
        { numero_item: numero, piso: pisos[numero] ?? "" },
        { fetch },
      );
      setDisputa(resposta.disputa);
      setPisos((atuais) => ({ ...atuais, [numero]: undefined }));
      setSituacao({
        texto: `Piso do item ${numero} trocado na plataforma.`,
      });
    } catch (erro) {
      setSituacao({
        erro:
          erro?.explicacao ?? "Não deu para mudar o Piso. Confira a conexão.",
      });
    } finally {
      setMudando(null);
    }
  }

  const lidoEm = disputa.itens[0]?.lido_em;

  return (
    <section className="bloco so-na-tela" aria-label="Disputa">
      <h2>Disputa</h2>
      <PreparacaoDeLance
        disputa={disputa}
        aoUsarPiso={(numeroItem, piso) =>
          setPisos((atuais) => ({
            ...atuais,
            [numeroItem]: String(piso),
          }))
        }
      />
      <p className="fraco">
        O lance automático da plataforma dá os lances até o Piso de cada item. O
        Shoyu não dá lance.
        {lidoEm && ` Lido em ${DATA_E_HORA.format(new Date(lidoEm))}.`}
      </p>
      <div className="tabela-rola">
        <table className="tabela-proposta">
          <thead>
            <tr>
              <th>Item</th>
              <th>Melhor lance</th>
              <th>Seu lance</th>
              <th>Posição</th>
              <th>Piso</th>
            </tr>
          </thead>
          <tbody>
            {disputa.itens.map((item) => (
              <tr key={item.numero_item}>
                <td>{item.numero_item}</td>
                <td>
                  {item.melhor_lance === null
                    ? "—"
                    : formatarValor(item.melhor_lance)}
                </td>
                <td>
                  {item.meu_lance === null
                    ? "—"
                    : formatarValor(item.meu_lance)}
                </td>
                <td>{item.posicao === null ? "—" : `${item.posicao}º`}</td>
                <td>
                  <input
                    className="campo campo-preco"
                    type="text"
                    inputMode="decimal"
                    placeholder={
                      item.piso === null ? "Sem Piso" : formatarValor(item.piso)
                    }
                    aria-label={`Piso novo do item ${item.numero_item}`}
                    value={pisos[item.numero_item] ?? ""}
                    onChange={(evento) =>
                      setPisos((atuais) => ({
                        ...atuais,
                        [item.numero_item]: evento.target.value,
                      }))
                    }
                  />{" "}
                  <button
                    className="btn b3"
                    type="button"
                    onClick={() => mudar(item.numero_item)}
                    disabled={
                      mudando !== null || !pisos[item.numero_item]?.trim()
                    }
                  >
                    {mudando === item.numero_item
                      ? "Mudando..."
                      : "Mudar o Piso"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <SituacaoDoRascunho situacao={situacao} />
    </section>
  );
}

function SituacaoDoRascunho({ situacao }) {
  if (!situacao) return null;

  return (
    <p className={situacao.erro ? "aviso" : "fraco"} role="status">
      {situacao.erro ?? situacao.texto}
    </p>
  );
}

export default function MontarProposta({
  edital,
  empresa,
  preenchido,
  rascunho,
  disputa,
  hoje,
}) {
  const voltar = `/editais/${edital.id}?cnpj=${empresa.cnpj}`;
  const {
    itens,
    dados,
    situacao,
    mudarItem,
    mudarDado,
    aprovacao,
    aprovando,
    aprovar,
    envio,
  } = useRascunho(
    edital,
    inicioDoRascunho(rascunho, preenchido),
    rascunho?.aprovacao ?? null,
    rascunho?.envio ?? null,
  );

  return (
    <>
      <Cabecalho titulo={`Shoyu · Proposta · ${edital.objeto_compra}`} />
      <header className="topo">
        <Logo href="/app#oportunidades" />
        <a className="volta" href={voltar}>
          ← Voltar para o edital
        </a>
      </header>

      <main className="edital">
        <p className="eyebrow">montar proposta</p>
        <h1>{edital.objeto_compra}</h1>

        <section className="bloco so-na-tela" aria-label="Como usar">
          <p>
            A proposta e as declarações já saem com os dados da empresa.
            Preencha os preços e os campos em branco e salve em PDF. O que você
            preenche fica guardado no rascunho, e só os itens com preço saem no
            PDF. O Piso de cada item é o menor preço que você aceita no lance
            automático, e não sai no PDF. Se o edital tiver modelo próprio,
            confira e use o texto dele. Endereço, representante e banco vêm das{" "}
            <a href="/app#configuracoes">Configurações</a> do painel.
          </p>
          <div className="acoes">
            <button
              className="btn b2"
              type="button"
              onClick={() => window.print()}
            >
              Salvar em PDF
            </button>
            <BaixarKit cnpj={empresa.cnpj} />
          </div>
          <SituacaoDoRascunho situacao={situacao} />
          <Aprovacao
            aprovacao={aprovacao}
            aprovando={aprovando}
            aprovar={aprovar}
            semPiso={semLanceAutomatico(edital, itens)}
          />
          <Envio envio={envio} />
        </section>

        <Disputa editalId={edital.id} inicio={disputa} />

        <PropostaDePreco
          edital={edital}
          empresa={empresa}
          hoje={hoje}
          itens={itens}
          mudarItem={mudarItem}
          dados={dados}
          mudarDado={mudarDado}
        />
        <Declaracoes edital={edital} empresa={empresa} hoje={hoje} />
      </main>
    </>
  );
}
