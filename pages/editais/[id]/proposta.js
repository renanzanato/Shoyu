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
import { baixarKit, guardarRascunhoDaProposta } from "models/cliente.js";
import configuracoesDaEmpresa from "models/configuracoes-da-empresa.js";
import { formatarCpf } from "models/cpf.js";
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
// navegador também, traz tudo de volta.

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
                      <input
                        className="campo campo-preco"
                        type="text"
                        inputMode="decimal"
                        placeholder="R$ 0,00"
                        aria-label={`Preço unitário do item ${item.numero_item}`}
                        value={precos[item.id] ?? ""}
                        onChange={(evento) =>
                          mudarItem(numero, { preco: evento.target.value })
                        }
                        onBlur={(evento) =>
                          mudarItem(numero, {
                            preco: precoFormatado(evento.target.value),
                          })
                        }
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

// Declarações que quase todo edital da Lei 14.133/2021 pede. O texto é o
// padrão: o edital pode trazer modelo próprio, que vale mais.
function declaracoes(empresa) {
  const lista = [
    {
      titulo: "Declaração de cumprimento dos requisitos de habilitação",
      texto:
        "declara, sob as penas da lei, que cumpre plenamente os requisitos de habilitação exigidos no edital e que a proposta apresentada está em conformidade com as exigências do instrumento convocatório (art. 63, I, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de inexistência de fatos impeditivos",
      texto:
        "declara, sob as penas da lei, que até a presente data inexistem fatos impeditivos para a sua habilitação no presente processo, ciente da obrigatoriedade de declarar ocorrências posteriores, e que não está suspensa, impedida ou declarada inidônea para licitar ou contratar com a Administração Pública.",
    },
    {
      titulo: "Declaração de que não emprega menor",
      texto:
        "declara, para fins do disposto no art. 7º, XXXIII, da Constituição Federal e no art. 68, VI, da Lei nº 14.133/2021, que não emprega menor de 18 anos em trabalho noturno, perigoso ou insalubre e não emprega menor de 16 anos, salvo na condição de aprendiz, a partir de 14 anos.",
    },
    {
      titulo: "Declaração de reserva de cargos",
      texto:
        "declara que cumpre as exigências de reserva de cargos para pessoa com deficiência e para reabilitado da Previdência Social, previstas em lei e em outras normas específicas (art. 63, IV, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de custos na proposta",
      texto:
        "declara que a proposta econômica compreende a integralidade dos custos para atendimento dos direitos trabalhistas assegurados na Constituição Federal, nas leis trabalhistas, nas normas infralegais, nas convenções coletivas de trabalho e nos termos de ajustamento de conduta vigentes na data de entrega da proposta (art. 63, § 1º, da Lei nº 14.133/2021).",
    },
    {
      titulo: "Declaração de elaboração independente de proposta",
      texto:
        "declara que a proposta apresentada foi elaborada de maneira independente, sem que o seu conteúdo tenha sido, no todo ou em parte, informado, discutido ou recebido de qualquer outro participante potencial ou de fato da licitação.",
    },
  ];

  if (empresa.me_epp) {
    lista.push({
      titulo: "Declaração de microempresa ou empresa de pequeno porte",
      texto:
        "declara, sob as penas da lei, que se enquadra como microempresa ou empresa de pequeno porte nos termos da Lei Complementar nº 123/2006, que não está incluída nas vedações do § 4º do seu art. 3º e que, no ano-calendário de realização da licitação, ainda não celebrou contratos com a Administração Pública cujos valores somados extrapolem a receita bruta máxima admitida para fins de enquadramento (art. 4º, § 2º, da Lei nº 14.133/2021).",
    });
  }

  return lista;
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

// Guarda o rascunho no servidor um pouco depois da última mudança. O
// servidor confere (item, preço, ME/EPP, prazo) e devolve o motivo. Uma
// gravação espera a anterior: fora de ordem, a mais velha valeria.
function useRascunho(editalId, inicio) {
  const [rascunho, setRascunho] = useState(inicio);
  const [situacao, setSituacao] = useState(null);
  const mudou = useRef(false);
  const fila = useRef(Promise.resolve());

  useEffect(() => {
    if (!mudou.current) return undefined;

    const espera = setTimeout(() => {
      fila.current = fila.current.then(() => guardar(rascunho));
    }, ESPERA_PARA_GUARDAR_EM_MS);

    async function guardar(atual) {
      setSituacao({ texto: "Guardando o rascunho..." });

      try {
        await guardarRascunhoDaProposta(
          editalId,
          {
            itens: Object.entries(atual.itens).map(([numero, item]) => ({
              numero_item: Number(numero),
              ...item,
            })),
            dados: atual.dados,
          },
          { fetch },
        );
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

  function mudarItem(numero, mudanca) {
    mudou.current = true;
    setRascunho((atual) => ({
      ...atual,
      itens: {
        ...atual.itens,
        [numero]: { preco: "", marca: "", ...atual.itens[numero], ...mudanca },
      },
    }));
  }

  function mudarDado(campo) {
    return (valor) => {
      mudou.current = true;
      setRascunho((atual) => ({
        ...atual,
        dados: { ...atual.dados, [campo]: valor },
      }));
    };
  }

  return { ...rascunho, situacao, mudarItem, mudarDado };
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
  hoje,
}) {
  const voltar = `/editais/${edital.id}?cnpj=${empresa.cnpj}`;
  const { itens, dados, situacao, mudarItem, mudarDado } = useRascunho(
    edital.id,
    inicioDoRascunho(rascunho, preenchido),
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
            PDF. Se o edital tiver modelo próprio, confira e use o texto dele.
            Endereço, representante e banco vêm das{" "}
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
        </section>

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
