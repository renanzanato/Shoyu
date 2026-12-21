// O painel (/app) com os dados de verdade: os editais
// da empresa (GET /api/v1/empresas/<cnpj>/oportunidades), o funil (GET
// /api/v1/minha-empresa/funil) e os documentos (GET
// /api/v1/minha-empresa/documentos), no formato que as telas mostram.
// Só funções puras: este arquivo vai para o navegador.

import {
  cidadeUf,
  diaEHora,
  diasAte,
  formatarPrazo,
  formatarValor,
  prazoCurto,
  textoDosDias,
  valorCurto,
} from "models/apresentacao.js";
import prontidaoCatalogo from "models/prontidao.js";
import {
  NOMES_DOS_RESULTADOS,
  textoDoResultado,
} from "models/textos-do-resultado.js";
import { LINK_DO_ACESSO, textoDaSessao } from "models/textos-da-sessao.js";
import {
  aprovaveis as documentosAprovaveis,
  textoDaSessaoPublica,
} from "models/textos-da-sessao-publica.js";

// A partir dessa nota de encaixe (0 a 100), o edital "combina muito".
const NOTA_ALTA = 70;
// A partir dessa nota, o encaixe é médio; abaixo, fraco.
const NOTA_MEDIA = 40;

// A cor da etiqueta de Encaixe, igual no painel e na Home.
export function classeDoEncaixe(nota) {
  if (nota >= NOTA_ALTA) return "t-ok";
  if (nota >= NOTA_MEDIA) return "t-y";
  return "t-n";
}

function primeiraLetraMaiuscula(texto) {
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}

// O título do cartão: o que a IA resumiu, ou o objeto do edital cortado.
function tituloDoEdital(edital, tamanho = 90) {
  const resumo = edital.resumo?.o_que_compra;
  const texto = String(resumo || edital.objeto_compra || "Edital sem objeto")
    .replace(/\s+/g, " ")
    .trim();

  const titulo =
    texto.length > tamanho ? `${texto.slice(0, tamanho).trimEnd()}…` : texto;

  return primeiraLetraMaiuscula(titulo.replace(/\.$/, ""));
}

// Quantos documentos faltam (a mesma conta do checklist), ou null se as
// exigências do edital ainda não foram lidas.
function pendencias(edital, { empresa, marcados = {}, certidoes = {} }) {
  if (!edital.exigencias || !empresa) return null;

  const { resumo } = prontidaoCatalogo.montarChecklist({
    exigencias: edital.exigencias,
    empresa,
    marcados,
    certidoes,
    prazo: edital.data_encerramento_proposta,
  });

  return { faltam: resumo.faltam, total: resumo.total };
}

const ROTULOS_DA_ORIGEM = {
  aceitando: "Aceitando",
  nao_aceitando: "Não aceitando",
  nao_confirmado: "Não confirmado",
  sem_integracao: "Sem integração",
};

const ORIGEM_NAO_CONFERIDA =
  "A fase na plataforma de origem ainda não foi conferida.";

// A Confirmação na origem (models/confirmacao-na-origem.js): Aceitando, Não
// aceitando ou Não confirmado. Quando o Não confirmado é porque o Shoyu não
// lê a plataforma, a tela diz "Sem integração" (GLOSSARY.md).
function confirmacaoNaOrigem(origem) {
  if (!origem?.estado) {
    return {
      estado: "nao_confirmado",
      rotulo: ROTULOS_DA_ORIGEM.nao_confirmado,
      descricao: ORIGEM_NAO_CONFERIDA,
      link: null,
    };
  }

  const estado =
    origem.estado === "nao_confirmado" && origem.motivo === "sem_integracao"
      ? "sem_integracao"
      : origem.estado;

  return {
    estado,
    rotulo: ROTULOS_DA_ORIGEM[estado] ?? ROTULOS_DA_ORIGEM.nao_confirmado,
    descricao: origem.descricao ?? ORIGEM_NAO_CONFERIDA,
    link: origem.fonte?.link ?? null,
  };
}

// A Elegibilidade que o cartão mostra, sempre com motivo, Fonte e
// Confirmação na origem. Fora do escopo das regras (models/elegibilidade.js)
// a API devolve null: vale o prazo do PNCP, e a tela diz isso.
function elegibilidadeDoEdital(edital) {
  const decisao = edital.elegibilidade;
  const origem = confirmacaoNaOrigem(
    decisao?.origem ?? edital.confirmacao_na_origem,
  );

  if (!decisao) {
    return {
      status: "nao_avaliado",
      texto: "Prazo aberto no PNCP",
      motivo:
        "O Shoyu ainda não confere a fase deste tipo de edital na origem: vale o que o PNCP publica.",
      fonte: { nome: "PNCP", link: edital.link_pncp ?? null },
      origem,
    };
  }

  return {
    status: decisao.status,
    texto: decisao.texto,
    motivo: decisao.motivo,
    fonte: { nome: decisao.fonte.nome, link: decisao.fonte.link ?? null },
    origem,
  };
}

// Um edital da API no formato do cartão.
export function editalParaCartao(edital, daEmpresa = {}, agora = new Date()) {
  return {
    id: edital.id,
    titulo: tituloDoEdital(edital),
    resumoDaIa: Boolean(edital.resumo?.o_que_compra),
    objeto: edital.objeto_compra ?? "",
    orgao: edital.orgao_razao_social ?? "Órgão não informado",
    modalidade: edital.modalidade_nome ?? "Modalidade não informada",
    local: cidadeUf(edital.unidade_municipio_nome, edital.unidade_uf_sigla),
    valor: valorCurto(edital.valor_total_estimado),
    valorCompleto: formatarValor(edital.valor_total_estimado),
    prazo: prazoCurto(edital.data_encerramento_proposta),
    prazoCompleto: formatarPrazo(edital.data_encerramento_proposta),
    dias: diasAte(edital.data_encerramento_proposta, agora),
    nota: edital.nota ?? 0,
    detalhamento: edital.detalhamento ?? {},
    motivos: edital.motivos ?? [],
    perto: (edital.motivos ?? []).some(({ tipo }) => tipo === "localizacao"),
    elegibilidade: elegibilidadeDoEdital(edital),
    linkOriginal: edital.link_original ?? null,
    pendencias: pendencias(edital, daEmpresa),
  };
}

// O edital de GET /api/v1/editais/<id> no formato do cartão, para o
// detalhe de um cartão do funil que não está na página carregada de
// Oportunidades. Ali a fase na origem vem em fase_na_origem, e o encaixe
// (que depende da empresa) não vem: nota null.
export function cartaoDoDetalhe(detalhe, daEmpresa = {}, agora = new Date()) {
  const edital = {
    ...detalhe,
    confirmacao_na_origem: detalhe.fase_na_origem ?? null,
    // Ali elas vêm como estão guardadas; a lista usa só as lidas na versão
    // de hoje.
    exigencias: prontidaoCatalogo.exigenciasParaLista(detalhe.exigencias),
  };

  return {
    ...editalParaCartao(edital, daEmpresa, agora),
    nota: null,
    carregando: false,
  };
}

// O cartão que o detalhe mostra enquanto GET /api/v1/editais/<id> não
// chega: só os dados que o item do funil já tem.
export function cartaoDoItem(item, agora = new Date()) {
  return {
    ...editalParaCartao({ ...item, id: item.edital_id }, {}, agora),
    nota: null,
    carregando: true,
  };
}

// A página completa do edital, com o checklist de Prontidão da empresa.
function linkDaPaginaDoEdital(id, cnpj) {
  return cnpj
    ? `/editais/${id}?cnpj=${encodeURIComponent(cnpj)}`
    : `/editais/${id}`;
}

// Os editais que combinam, mas não entram em novas oportunidades
// (fora_das_novas da API), cada um com a situação, o motivo e a Fonte.
export function foraDasNovas(itens = [], cnpj) {
  return (itens ?? []).map((item) => ({
    id: item.id,
    titulo: tituloDoEdital(item),
    nota: item.nota ?? 0,
    link: linkDaPaginaDoEdital(item.id, cnpj),
    elegibilidade: elegibilidadeDoEdital(item),
  }));
}

export const filtros = {
  todos: { titulo: "Todos", aceita: () => true },
  combina: {
    titulo: "Combina muito",
    aceita: (edital) => edital.nota >= NOTA_ALTA,
  },
  prazo: {
    titulo: "Prazo curto",
    aceita: (edital) => edital.dias !== null && edital.dias <= 7,
  },
  perto: { titulo: "Perto de você", aceita: (edital) => edital.perto },
  prontos: {
    titulo: "Documentos em dia",
    aceita: (edital) => edital.pendencias?.faltam === 0,
  },
};

// Os KPIs da aba: o total vem da API (todas as oportunidades abertas); as
// outras contagens só podem ser feitas nos editais já carregados, e dizem
// isso enquanto houver mais páginas, para não contradizer o total.
export function indicadores(cartoes, { total, pagina, totalPaginas }) {
  return {
    total,
    combina: cartoes.filter(filtros.combina.aceita).length,
    prazo: cartoes.filter(filtros.prazo.aceita).length,
    sobre:
      pagina < totalPaginas
        ? `entre os ${contar(cartoes.length, "edital carregado", "editais carregados")}`
        : null,
  };
}

// Tira da lista o que já está no funil ou foi descartado.
export function semOsDoFunil(cartoes, funil) {
  const fora = new Set(
    [...funil.itens, ...funil.descartados].map(({ edital_id }) => edital_id),
  );

  return cartoes.filter(({ id }) => !fora.has(id));
}

// Um item do funil (da API) no formato do cartão do kanban: quem moveu por
// último (a pessoa ou o Shoyu, com a fonte) e o resultado que o Shoyu achou
// no PNCP. Resultado com o edital fora de Resultado é a divergência: a
// pessoa escolheu outra etapa, e o cartão mostra a fonte para ela decidir.
export function itemDoFunil(item, agora = new Date()) {
  const orgao = item.orgao_razao_social ? ` · ${item.orgao_razao_social}` : "";
  const peloShoyu = item.movido_por === "shoyu";
  const dias = diasAte(item.data_encerramento_proposta, agora);
  const prazo = textoDosDias(dias);

  return {
    id: item.edital_id,
    etapa: item.etapa,
    titulo: `${tituloDoEdital(item, 60)}${orgao}`,
    resumo: [
      valorCurto(item.valor_total_estimado),
      `até ${prazoCurto(item.data_encerramento_proposta)}`,
      prazo,
    ]
      .filter(Boolean)
      .join(" · "),
    dias,
    // Analisando e Documentos ainda são antes da proposta. Prazo curto ou
    // já encerrado é o que pede a pessoa agora.
    pedeAtencao:
      (item.etapa === "analisando" || item.etapa === "documentos") &&
      dias !== null &&
      dias <= 7,
    movidoPor: {
      texto: peloShoyu ? "Movido pelo Shoyu" : "Movido por você",
      fonte: peloShoyu ? (item.fonte ?? null) : null,
    },
    resultado: item.resultado
      ? {
          texto: NOMES_DOS_RESULTADOS[item.resultado],
          fonte: item.resultado_fonte ?? null,
          divergente: item.etapa !== "resultado",
        }
      : null,
  };
}

// Um aviso do Shoyu (GET /api/v1/minha-empresa/avisos) como a aba Avisos
// mostra: o resultado de um edital do Funil, ou a Sessão na plataforma que
// parou ou precisa da pessoa (issue #98). `link` e `textoDoLink`: para onde
// o aviso leva (a fonte, ou a aba Acesso); `fora`: abre noutra aba.
export function avisoParaTela(aviso, agora = new Date()) {
  if (aviso.tipo === "sessao") {
    return {
      id: aviso.id,
      lido: aviso.lido,
      ...textoDaSessao(aviso),
      edital: "Acesso à plataforma",
      link: LINK_DO_ACESSO,
      textoDoLink: "Abrir o acesso",
      fora: false,
      quando: diaEHora(aviso.criado_em),
    };
  }

  const orgao = aviso.orgao_razao_social
    ? ` · ${aviso.orgao_razao_social}`
    : "";

  if (aviso.tipo === "sessao_publica") {
    const { titulo, prazo, restante, detalhe } = textoDaSessaoPublica(
      aviso,
      agora,
    );
    const aprovaveis = documentosAprovaveis(aviso.documentos);
    const pedeOrdem =
      aviso.pendencia_id &&
      (aviso.evento === "recurso" ||
        aviso.evento === "mensagem" ||
        (aviso.evento === "convocacao" && aprovaveis.length > 0));

    return {
      id: aviso.id,
      lido: aviso.lido,
      titulo,
      prazo,
      restante,
      detalhe,
      edital: `${tituloDoEdital(aviso, 80)}${orgao}`,
      link: `/editais/${aviso.edital_id}`,
      textoDoLink: "Abrir o edital",
      fora: false,
      quando: diaEHora(aviso.criado_em),
      // O que a pessoa aprova aqui mesmo: na convocação, um clique anexa os
      // documentos em dia; no recurso, ela escreve o motivo; na mensagem do
      // pregoeiro, ela edita o rascunho e manda.
      ordem: pedeOrdem
        ? {
            pendenciaId: aviso.pendencia_id,
            tipo: aviso.tipo_da_pendencia ?? aviso.evento,
            sugestao: aviso.sugestao ?? "",
            documentos: aprovaveis.map(({ tipo, nome }) => ({ tipo, nome })),
            faltando: aviso.documentos
              .filter((documento) => !documento.tem)
              .map(({ pedido }) => pedido),
          }
        : null,
    };
  }

  return {
    id: aviso.id,
    lido: aviso.lido,
    ...textoDoResultado(aviso),
    edital: `${tituloDoEdital(aviso, 80)}${orgao}`,
    link: aviso.fonte,
    textoDoLink: "Ver a fonte",
    fora: true,
    quando: diaEHora(aviso.criado_em),
  };
}

function compararPrazo(a, b) {
  const prazo = (item) =>
    item.data_encerramento_proposta
      ? new Date(item.data_encerramento_proposta).getTime()
      : Number.POSITIVE_INFINITY;

  return prazo(a) - prazo(b);
}

// { [etapa.id]: [cartões] }, na ordem das etapas. Dentro da etapa, o prazo
// mais curto primeiro; sem prazo, no fim.
export function colunasDoFunil(etapas, itens, agora = new Date()) {
  return Object.fromEntries(
    etapas.map(({ id }) => [
      id,
      itens
        .filter((item) => item.etapa === id)
        .sort(compararPrazo)
        .map((item) => itemDoFunil(item, agora)),
    ]),
  );
}

// O que ainda pede proposta (Analisando e Documentos) e fecha em até 7
// dias, ou já passou do prazo. Perdido não entra: saiu da disputa.
export function resumoDosPrazos(itens, agora = new Date()) {
  let curtos = 0;
  let encerrados = 0;

  for (const item of itens) {
    if (item.etapa !== "analisando" && item.etapa !== "documentos") continue;
    if (item.resultado === "perdeu") continue;

    const dias = diasAte(item.data_encerramento_proposta, agora);

    if (dias === null || dias > 7) continue;
    if (dias < 0) encerrados += 1;
    else curtos += 1;
  }

  const partes = [];

  if (curtos === 1) partes.push("1 edital fecha em até 7 dias");
  else if (curtos > 1) partes.push(`${curtos} editais fecham em até 7 dias`);

  if (encerrados === 1) {
    partes.push("1 edital já passou do prazo da proposta");
  } else if (encerrados > 1) {
    partes.push(`${encerrados} editais já passaram do prazo da proposta`);
  }

  return partes.join(" · ");
}

// A etapa seguinte, ou null na última.
export function proximaEtapa(etapas, atual) {
  const indice = etapas.findIndex(({ id }) => id === atual);

  return etapas[indice + 1] ?? null;
}

// A etapa anterior, ou null na primeira.
export function etapaAnterior(etapas, atual) {
  const indice = etapas.findIndex(({ id }) => id === atual);

  return indice > 0 ? etapas[indice - 1] : null;
}

// Põe (ou move) o item no funil local, sem esperar a API. Descartado vai
// para os descartados, com os dados do edital.
export function moverNoFunil(funil, item) {
  const { itens, descartados } = tirarDoFunil(funil, item.edital_id);

  if (item.etapa === "descartado") {
    return { ...funil, itens, descartados: [...descartados, item] };
  }

  return { ...funil, itens: [...itens, item], descartados };
}

// Quando a gravação de um edital falha: só ele volta para onde estava em
// `antes` (etapa, descartados ou fora do funil). O que mudou nos outros
// enquanto isso fica.
export function comoEstava(funil, antes, editalId) {
  const doEdital = ({ edital_id }) => edital_id === editalId;
  const anterior =
    antes.itens.find(doEdital) ?? antes.descartados.find(doEdital);

  return anterior
    ? moverNoFunil(funil, anterior)
    : tirarDoFunil(funil, editalId);
}

// Tira o edital do funil local (das etapas e dos descartados): ele volta
// para a lista de Oportunidades. É o "remover do funil" e o "restaurar".
export function tirarDoFunil(funil, editalId) {
  const outro = ({ edital_id }) => edital_id !== editalId;

  return {
    ...funil,
    itens: funil.itens.filter(outro),
    descartados: funil.descartados.filter(outro),
  };
}

// Do cartão da lista para o item do funil (os campos que a API devolveria).
export function cartaoParaItem(cartao, edital, etapa) {
  return {
    edital_id: cartao.id,
    etapa,
    objeto_compra: edital?.objeto_compra ?? cartao.objeto,
    resumo: edital?.resumo ?? null,
    orgao_razao_social: edital?.orgao_razao_social ?? null,
    valor_total_estimado: edital?.valor_total_estimado ?? null,
    data_encerramento_proposta: edital?.data_encerramento_proposta ?? null,
  };
}

const CLASSE_DA_SITUACAO = {
  valida: "t-ok",
  vence_em_breve: "t-y",
  vencida: "t-no",
  faltando: "t-n",
};

// Um documento de GET /api/v1/minha-empresa/documentos na linha da tabela.
export function linhaDoDocumento(documento) {
  const validade = documento.temValidade
    ? prontidaoCatalogo.dataBrasileira(
        documento.enviado?.validade ?? documento.consultada?.validade ?? null,
      )
    : "não vence";

  return {
    tipo: documento.tipo,
    nome: documento.nome,
    validade,
    // A validade em AAAA-MM-DD (ou null), para ordenar por urgência.
    validadeIso: documento.temValidade
      ? (documento.enviado?.validade ?? documento.consultada?.validade ?? null)
      : null,
    situacao: documento.situacao,
    classe: CLASSE_DA_SITUACAO[documento.situacao] ?? "t-n",
    comoObter: documento.comoObter ?? null,
    precisaAcao: documento.situacao !== "valida",
    temValidade: Boolean(documento.temValidade),
    // Consultada pelo Shoyu (certidões automáticas), sem arquivo enviado.
    conferida: Boolean(documento.consultada),
    nomeDoArquivo: documento.enviado?.nomeArquivo ?? null,
    validadeEnviada: documento.enviado?.validade ?? null,
  };
}

// O que impede o envio do PDF de uma linha, já no navegador, ou null. As
// mensagens são as da API, que confere tudo de novo (e se é mesmo PDF).
export function problemaDoEnvio(linha, { arquivo, validade }) {
  if (!arquivo) return "Escolha o arquivo PDF.";
  if (arquivo.size > prontidaoCatalogo.TAMANHO_MAXIMO_DO_PDF) {
    return "O arquivo pode ter até 5 MB.";
  }
  if (linha.temValidade && !validade) return "Informe a validade do documento.";

  return null;
}

// A aba Documentos na ordem da urgência: vencido primeiro (o que venceu há
// mais tempo antes), depois o que vence em breve (a validade mais perto
// antes), o que falta, e por fim o que está em dia. Empate mantém a ordem
// que veio da API.
const URGENCIA_DO_DOCUMENTO = {
  vencida: 0,
  vence_em_breve: 1,
  faltando: 2,
  valida: 3,
};

export function ordenarDocumentosPorUrgencia(linhas) {
  return linhas
    .map((linha, indice) => ({ linha, indice }))
    .sort((a, b) => {
      const urgencia =
        (URGENCIA_DO_DOCUMENTO[a.linha.situacao] ?? 4) -
        (URGENCIA_DO_DOCUMENTO[b.linha.situacao] ?? 4);
      if (urgencia !== 0) return urgencia;

      const validadeA = a.linha.validadeIso ?? "9999-12-31";
      const validadeB = b.linha.validadeIso ?? "9999-12-31";
      if (validadeA !== validadeB) return validadeA < validadeB ? -1 : 1;

      return a.indice - b.indice;
    })
    .map(({ linha }) => linha);
}

// A chance de vitória (plano Pro) como a tela mostra, a partir da resposta
// do servidor (models/chance-da-empresa.js). Quem não é Pro vê o bloqueio,
// sem número; quem é Pro e ainda não tem base vê a ausência de base, com
// quantos semelhantes existem e quantos o modelo pede. Nenhum cálculo aqui:
// o número, quando existe, vem pronto do servidor.
export function textoDaChance(chance) {
  if (!chance) return null;

  if (chance.estado === "bloqueado_plano_pro") {
    return {
      titulo: "Chance de vitória: exclusiva do plano Pro",
      detalhe: "Sem assinatura Pro ativa, nenhum número é mostrado aqui.",
    };
  }

  if (chance.estado === "sem_base_suficiente") {
    const semelhantes = chance.base?.semelhantes ?? 0;
    const minimo = chance.base?.minimo ?? 30;

    return {
      titulo: "Chance de vitória (Pro): sem base suficiente ainda",
      detalhe: `${semelhantes} ${semelhantes === 1 ? "pregão semelhante" : "pregões semelhantes"} na base; o modelo pede pelo menos ${minimo} para estimar sem inventar número.`,
    };
  }

  if (chance.estado === "inelegivel") {
    return {
      titulo: "Chance de vitória (Pro): fora da disputa por enquanto",
      detalhe:
        chance.pendencias?.length > 0
          ? `Resolva antes: ${chance.pendencias.join(", ")}.`
          : chance.mensagem,
    };
  }

  if (chance.estado === "estimada" && chance.chance !== null) {
    const percentual = (valor) =>
      `${Math.round(valor * 100)}%`.replace(".", ",");

    return {
      titulo: `Chance de vitória (Pro): ${percentual(chance.chance)}`,
      detalhe: chance.faixa
        ? `Faixa provável de ${percentual(chance.faixa.minima)} a ${percentual(chance.faixa.maxima)}, com ${chance.base?.semelhantes ?? 0} pregões semelhantes na base.`
        : chance.mensagem,
    };
  }

  return {
    titulo: "Chance de vitória (Pro)",
    detalhe: chance.mensagem ?? "Sem estimativa agora.",
  };
}

// Quantos documentos pedem atenção (vencidos, vencendo ou faltando).
export function documentosComPendencia(linhas) {
  return linhas.filter(({ precisaAcao }) => precisaAcao).length;
}

// O primeiro nome, para o "Olá, Maria".
export function primeiroNome(usuario) {
  const nome = usuario?.nome?.trim();
  if (nome) return nome.split(/\s+/)[0];
  if (usuario?.email) return usuario.email.split("@")[0];

  return "";
}

export function nomeDaEmpresa(empresa) {
  return empresa?.nome_fantasia || empresa?.razao_social || "";
}

// "CNAE 4761-0/03 · papelaria · Ativa · Campinas/SP"
export function descricaoDaEmpresa(empresa) {
  const cnae = empresa.cnae_principal_codigo
    ? `CNAE ${String(empresa.cnae_principal_codigo).replace(
        /^(\d{4})(\d)(\d{2})$/,
        "$1-$2/$3",
      )}`
    : null;

  return [
    cnae,
    empresa.cnae_principal_descricao?.toLowerCase(),
    empresa.situacao_cadastral_nome
      ? primeiraLetraMaiuscula(empresa.situacao_cadastral_nome.toLowerCase())
      : null,
    cidadeUf(empresa.municipio_nome, empresa.uf_sigla),
  ]
    .filter(Boolean)
    .join(" · ");
}

function contar(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

function situacaoCadastral(empresa) {
  const nome = empresa.situacao_cadastral_nome?.trim();
  if (!nome) return "Situação cadastral não informada";

  return `${primeiraLetraMaiuscula(nome.toLowerCase())} na Receita Federal`;
}

function contadorDeOportunidades(editais) {
  const base = {
    aba: "oportunidades",
    titulo: "Oportunidades",
    acao: "Ver oportunidades",
  };

  if (editais.estado === "pronto") {
    return {
      ...base,
      valor: editais.total,
      detalhe: "editais abertos para a sua empresa",
    };
  }

  return {
    ...base,
    valor: null,
    detalhe:
      editais.estado === "erro" ? "não deu para carregar agora" : "carregando…",
  };
}

// Centavos, para a soma de reais não acumular erro de ponto flutuante.
// Null, vazio, 0 e não-número ficam de fora: o PNCP manda 0 quando o valor
// é sigiloso ou não foi informado, e a coleta grava null (models/edital.js).
// A API ainda pode mandar o numeric do Postgres como texto.
function centavosDe(valor) {
  if (valor === null || valor === undefined || valor === "") return null;

  const numero = Number(valor);

  if (!Number.isFinite(numero) || numero <= 0) return null;

  return Math.round(numero * 100);
}

function notasDoValorEmDisputa(semValor, perdidos) {
  const notas = [];

  if (semValor === 1) {
    notas.push("1 edital ficou sem valor (não informado ou sigiloso)");
  } else if (semValor > 1) {
    notas.push(
      `${semValor} editais ficaram sem valor (não informado ou sigiloso)`,
    );
  }

  if (perdidos === 1) notas.push("1 perdido ficou de fora");
  else if (perdidos > 1) notas.push(`${perdidos} perdidos ficaram de fora`);

  return notas;
}

// O total que a empresa está disputando: a soma do valor estimado dos
// editais no funil, e a mesma soma em cada etapa. Descartados não entram
// (não estão em itens). Quem já tem resultado "perdeu" também não. Ganhou
// continua na soma. O funil não distingue edital cancelado (só ganhou ou
// perdeu, models/textos-do-resultado.js): esse caso fica na soma.
export function calcularValorEmDisputa(funil) {
  const porEtapa = Object.fromEntries(
    funil.etapas.map(({ id }) => [id, { centavos: 0, semValor: 0 }]),
  );
  let centavos = 0;
  let semValor = 0;
  let perdidos = 0;
  let ganhoCentavos = 0;
  let ganhos = 0;
  let ganhosSemValor = 0;

  for (const item of funil.itens) {
    if (item.resultado === "perdeu") {
      perdidos += 1;
      continue;
    }

    const ganhou = item.resultado === "ganhou";
    const parte = centavosDe(item.valor_total_estimado);
    const coluna = porEtapa[item.etapa];

    if (parte === null) {
      semValor += 1;
      if (coluna) coluna.semValor += 1;
      if (ganhou) ganhosSemValor += 1;
      continue;
    }

    centavos += parte;
    if (coluna) coluna.centavos += parte;
    if (ganhou) {
      ganhoCentavos += parte;
      ganhos += 1;
    }
  }

  const textoDaColuna = (coluna) => {
    if (coluna.centavos > 0) return formatarValor(coluna.centavos / 100);
    if (coluna.semValor > 0) return "sem valor";

    return null;
  };

  const notasDoGanho = [];

  if (ganhos > 0) {
    notasDoGanho.push(
      `${formatarValor(ganhoCentavos / 100)} em ${contar(
        ganhos,
        "edital ganho",
        "editais ganhos",
      )}, dentro do total`,
    );
  }

  if (ganhosSemValor === 1) {
    notasDoGanho.push("1 edital ganho ficou sem valor");
  } else if (ganhosSemValor > 1) {
    notasDoGanho.push(`${ganhosSemValor} editais ganhos ficaram sem valor`);
  }

  return {
    valor: centavos / 100,
    texto: formatarValor(centavos / 100),
    semValor,
    perdidos,
    notas: notasDoValorEmDisputa(semValor, perdidos),
    ganho: {
      valor: ganhoCentavos / 100,
      texto: formatarValor(ganhoCentavos / 100),
      ganhos,
      semValor: ganhosSemValor,
      notas: notasDoGanho,
    },
    porEtapa: Object.fromEntries(
      Object.entries(porEtapa).map(([id, coluna]) => [
        id,
        { valor: coluna.centavos / 100, texto: textoDaColuna(coluna) },
      ]),
    ),
  };
}

function contadorDoFunil(funil, hoje) {
  const partes = funil.etapas
    .map(({ id, nome }) => ({
      nome,
      quantos: funil.itens.filter(({ etapa }) => etapa === id).length,
    }))
    .filter(({ quantos }) => quantos > 0)
    .map(({ nome, quantos }) => `${quantos} em ${nome}`);

  if (funil.descartados.length > 0) {
    partes.push(contar(funil.descartados.length, "descartado", "descartados"));
  }

  const valorEmDisputa =
    funil.itens.length > 0 ? calcularValorEmDisputa(funil) : null;

  if (valorEmDisputa) {
    partes.push(...valorEmDisputa.notas, ...valorEmDisputa.ganho.notas);
  }

  const prazos = resumoDosPrazos(funil.itens, hoje);
  if (prazos) partes.push(prazos);

  return {
    aba: "funil",
    titulo: "Funil",
    valor: valorEmDisputa ? valorEmDisputa.texto : funil.itens.length,
    detalhe: partes.join(" · ") || "nenhum edital no funil ainda",
    acao: "Abrir o funil",
    destaque: Boolean(valorEmDisputa),
  };
}

const PENDENCIAS_DE_DOCUMENTO = [
  ["vencida", "vencido", "vencidos"],
  ["vence_em_breve", "vencendo", "vencendo"],
  ["faltando", "faltando", "faltando"],
];

function partesDasPendencias(documentos) {
  return PENDENCIAS_DE_DOCUMENTO.map(([situacao, singular, plural]) => {
    const quantos = documentos.filter(
      (linha) => linha.situacao === situacao,
    ).length;

    return quantos ? contar(quantos, singular, plural) : null;
  }).filter(Boolean);
}

// A frase da aba Documentos. O Início usa só a lista ("1 vencido · 2 faltando").
export function textoDasPendencias(documentos) {
  const pendentes = documentosComPendencia(documentos);

  if (pendentes === 0) return "Todos em dia.";

  const lista = partesDasPendencias(documentos).join(" · ");

  return `${lista} ${pendentes === 1 ? "pede" : "pedem"} atenção.`;
}

function contadorDeDocumentos(documentos) {
  const base = {
    aba: "documentos",
    titulo: "Documentos",
    acao: "Ver documentos",
  };

  if (!documentos) return { ...base, valor: null, detalhe: "carregando…" };

  const partes = partesDasPendencias(documentos);

  return {
    ...base,
    valor: documentosComPendencia(documentos),
    detalhe: partes.join(" · ") || "todos em dia",
  };
}

function situacaoDaCertidao(certidao, hoje) {
  if (certidao.situacao !== "regular") {
    return {
      estado: "pendencia",
      texto:
        "Com pendência (certidão positiva). Resolva no órgão antes de licitar.",
    };
  }

  if (!certidao.validade) return { estado: "regular", texto: "Regular" };

  if (certidao.validade < prontidaoCatalogo.dataEmBrasilia(hoje)) {
    return {
      estado: "vencida",
      texto: `Vencida em ${prontidaoCatalogo.dataBrasileira(certidao.validade)}`,
    };
  }

  return {
    estado: "regular",
    texto: `Regular, vale até ${prontidaoCatalogo.dataBrasileira(certidao.validade)}`,
  };
}

// certidoes: { certidoes, consultando, falhas, erro }, do que veio da API
// (GET .../oportunidades e POST .../certidoes).
function resumoDasCertidoes(
  { certidoes = {}, consultando = false, falhas = {}, erro = null },
  hoje,
) {
  const itens = prontidaoCatalogo.CERTIDOES_AUTOMATICAS.map((documento) => {
    const certidao = certidoes?.[documento];
    let situacao;

    if (certidao) situacao = situacaoDaCertidao(certidao, hoje);
    else if (falhas[documento])
      situacao = { estado: "falha", texto: falhas[documento] };
    else if (consultando)
      situacao = { estado: "consultando", texto: "Consultando…" };
    else situacao = { estado: "nao_consultada", texto: "Ainda não consultada" };

    return {
      documento,
      nome: prontidaoCatalogo.DOCUMENTOS[documento].nome,
      ...situacao,
      comprovante: certidao?.comprovante ?? null,
    };
  });

  return { consultando, erro, itens };
}

function documentosDaProntidao(pendencias) {
  if (!pendencias) {
    return {
      estado: "nao_lidos",
      texto: "O Shoyu ainda não leu os documentos que este edital pede.",
    };
  }

  const { faltam, total } = pendencias;

  if (faltam === 0) {
    return {
      estado: "em_dia",
      texto:
        total === 1
          ? "O documento que o edital pede está em dia."
          : `Os ${total} documentos que o edital pede estão em dia.`,
    };
  }

  return {
    estado: "faltando",
    texto: `${faltam === 1 ? "Falta 1" : `Faltam ${faltam}`} de ${total} documentos que o edital pede.`,
  };
}

// O bloco de Prontidão do detalhe rápido: o que o painel já sabe (situação
// cadastral e documentos lidos). Documentos em dia não bastam para dizer que
// a empresa está pronta: sanções, porte, ramo e certidões ficam no
// checklist completo da página do edital.
export function prontidao(cartao, empresa) {
  return {
    situacao: {
      ok: Boolean(empresa.pode_licitar),
      texto: situacaoCadastral(empresa),
    },
    documentos: documentosDaProntidao(cartao.pendencias),
    falta:
      "Sanções (CEIS/CNEP), porte, ramo e certidões são conferidos no checklist completo.",
    link: linkDaPaginaDoEdital(cartao.id, empresa.cnpj),
  };
}

// O que o Início mostra de quem já tem empresa: a empresa (com os alertas da
// situação cadastral), as certidões automáticas e os contadores de cada aba,
// com os dados que o painel já carregou.
export function resumoDoInicio({
  empresa,
  aviso,
  editais,
  funil,
  documentos,
  certidoes = {},
  hoje = new Date(),
}) {
  return {
    certidoes: resumoDasCertidoes(certidoes, hoje),
    empresa: {
      nome: nomeDaEmpresa(empresa),
      descricao: descricaoDaEmpresa(empresa),
      situacao: situacaoCadastral(empresa),
      podeLicitar: empresa.pode_licitar !== false,
      alertas: aviso ? [aviso] : [],
    },
    contadores: [
      contadorDeOportunidades(editais),
      contadorDoFunil(funil, hoje),
      contadorDeDocumentos(documentos),
    ],
  };
}

function oportunidadeDaPrevia(edital) {
  const nota = edital.nota ?? 0;
  const { status, texto, motivo, fonte } = elegibilidadeDoEdital(edital);

  return {
    id: edital.id,
    titulo: tituloDoEdital(edital),
    orgao: edital.orgao_razao_social ?? "Órgão não informado",
    valor: valorCurto(edital.valor_total_estimado),
    prazo: edital.data_encerramento_proposta
      ? `até ${prazoCurto(edital.data_encerramento_proposta)}`
      : "sem prazo",
    encaixe: { nota, classe: classeDoEncaixe(nota) },
    elegibilidade: { status, texto, motivo, fonte },
  };
}

// Formata a prévia da Home pública (/) a partir do cadastro da empresa e da
// primeira página de Oportunidades, respeitando o limite de exibição.
export function formatarPreviaDaHome(
  { empresa: dadosDaEmpresa, aviso },
  oportunidades,
  limite,
  mensagemSemEditais = "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
) {
  const empresa = {
    cnpj: dadosDaEmpresa.cnpj,
    nome: nomeDaEmpresa(dadosDaEmpresa),
    atividade: descricaoDaEmpresa(dadosDaEmpresa),
  };

  if (oportunidades.total === 0) {
    return {
      estado: "sem_editais",
      empresa,
      aviso: aviso ?? null,
      total: 0,
      oportunidades: [],
      mensagem: oportunidades.motivo_da_lista_vazia ?? mensagemSemEditais,
    };
  }

  return {
    estado: "encontrou",
    empresa,
    aviso: aviso ?? null,
    total: oportunidades.total,
    oportunidades: oportunidades.editais
      .slice(0, limite)
      .map(oportunidadeDaPrevia),
  };
}
