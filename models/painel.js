// O painel (/app) com os dados de verdade: os editais
// da empresa (GET /api/v1/empresas/<cnpj>/oportunidades), o funil (GET
// /api/v1/minha-empresa/funil) e os documentos (GET
// /api/v1/minha-empresa/documentos), no formato que as telas mostram.
// Só funções puras: este arquivo vai para o navegador.

import apresentacao from "models/apresentacao.js";
import documentos from "models/documentos.js";
import exigenciasLidas from "models/exigencias-lidas.js";

const DIA_EM_MS = 24 * 60 * 60 * 1000;

// A partir dessa nota de encaixe (0 a 100), o edital "combina muito".
export const NOTA_ALTA = 70;
// A partir dessa nota, o encaixe é médio; abaixo, fraco.
const NOTA_MEDIA = 40;

// A cor da etiqueta de Encaixe, igual no painel e na Home.
export function classeDoEncaixe(nota) {
  if (nota >= NOTA_ALTA) return "t-ok";
  if (nota >= NOTA_MEDIA) return "t-y";
  return "t-n";
}

const DIA_E_MES = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

const DIA_ISO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

const UM_DECIMAL = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});

// "R$ 48 mil", "R$ 1,2 mi", "R$ 950": o valor curto do cartão.
export function valorCurto(valor) {
  if (valor === null || valor === undefined) return "valor não informado";

  const numero = Number(valor);

  if (numero >= 1_000_000)
    return `R$ ${UM_DECIMAL.format(numero / 1_000_000)} mi`;
  if (numero >= 1_000) return `R$ ${Math.round(numero / 1_000)} mil`;

  return `R$ ${Math.round(numero)}`;
}

// Dias de calendário (em Brasília) até o prazo; null sem prazo.
export function diasAte(prazo, agora = new Date()) {
  if (!prazo) return null;

  const dia = (instante) => Date.parse(`${DIA_ISO.format(instante)}T00:00:00Z`);

  return Math.round((dia(new Date(prazo)) - dia(agora)) / DIA_EM_MS);
}

export function prazoCurto(prazo) {
  return prazo ? DIA_E_MES.format(new Date(prazo)) : "sem prazo";
}

function primeiraLetraMaiuscula(texto) {
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}

// O título do cartão: o que a IA resumiu, ou o objeto do edital cortado.
export function tituloDoEdital(edital, tamanho = 90) {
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
export function pendencias(edital, { empresa, marcados = {}, certidoes = {} }) {
  if (!edital.exigencias || !empresa) return null;

  const { resumo } = documentos.montarChecklist({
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
export function confirmacaoNaOrigem(origem) {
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
export function elegibilidadeDoEdital(edital) {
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
    local: apresentacao.cidadeUf(
      edital.unidade_municipio_nome,
      edital.unidade_uf_sigla,
    ),
    valor: valorCurto(edital.valor_total_estimado),
    valorCompleto: apresentacao.formatarValor(edital.valor_total_estimado),
    prazo: prazoCurto(edital.data_encerramento_proposta),
    prazoCompleto: apresentacao.formatarPrazo(
      edital.data_encerramento_proposta,
    ),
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
    exigencias: exigenciasLidas.paraLista(detalhe.exigencias),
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
export function linkDaPaginaDoEdital(id, cnpj) {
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

// Um item do funil (da API) no formato do cartão do kanban.
export function itemDoFunil(item) {
  const orgao = item.orgao_razao_social ? ` · ${item.orgao_razao_social}` : "";

  return {
    id: item.edital_id,
    etapa: item.etapa,
    titulo: `${tituloDoEdital(item, 60)}${orgao}`,
    resumo: `${valorCurto(item.valor_total_estimado)} · até ${prazoCurto(
      item.data_encerramento_proposta,
    )}`,
  };
}

// { [etapa.id]: [cartões] }, na ordem das etapas.
export function colunasDoFunil(etapas, itens) {
  return Object.fromEntries(
    etapas.map(({ id }) => [
      id,
      itens.filter((item) => item.etapa === id).map(itemDoFunil),
    ]),
  );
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

function dataBrasileira(data) {
  if (!data) return "—";
  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

// Um documento de GET /api/v1/minha-empresa/documentos na linha da tabela.
export function linhaDoDocumento(documento) {
  const validade = documento.temValidade
    ? dataBrasileira(
        documento.enviado?.validade ?? documento.consultada?.validade ?? null,
      )
    : "não vence";

  return {
    tipo: documento.tipo,
    nome: documento.nome,
    validade,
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

// O mesmo limite da API (models/documentos-da-empresa.js).
const TAMANHO_MAXIMO_DO_PDF = 5 * 1024 * 1024;

// O que impede o envio do PDF de uma linha, já no navegador, ou null. As
// mensagens são as da API, que confere tudo de novo (e se é mesmo PDF).
export function problemaDoEnvio(linha, { arquivo, validade }) {
  if (!arquivo) return "Escolha o arquivo PDF.";
  if (arquivo.size > TAMANHO_MAXIMO_DO_PDF) {
    return "O arquivo pode ter até 5 MB.";
  }
  if (linha.temValidade && !validade) return "Informe a validade do documento.";

  return null;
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
    apresentacao.cidadeUf(empresa.municipio_nome, empresa.uf_sigla),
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

function contadorDoFunil(funil) {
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

  return {
    aba: "funil",
    titulo: "Funil",
    valor: funil.itens.length,
    detalhe: partes.join(" · ") || "nenhum edital no funil ainda",
    acao: "Abrir o funil",
  };
}

const PENDENCIAS_DE_DOCUMENTO = [
  ["vencida", "vencido", "vencidos"],
  ["vence_em_breve", "vencendo", "vencendo"],
  ["faltando", "faltando", "faltando"],
];

function contadorDeDocumentos(documentos) {
  const base = {
    aba: "documentos",
    titulo: "Documentos",
    acao: "Ver documentos",
  };

  if (!documentos) return { ...base, valor: null, detalhe: "carregando…" };

  const partes = PENDENCIAS_DE_DOCUMENTO.map(([situacao, singular, plural]) => {
    const quantos = documentos.filter(
      (linha) => linha.situacao === situacao,
    ).length;
    return quantos ? contar(quantos, singular, plural) : null;
  }).filter(Boolean);

  return {
    ...base,
    valor: documentosComPendencia(documentos),
    detalhe: partes.join(" · ") || "todos em dia",
  };
}

// As certidões que o Shoyu consulta sozinho (infra/infosimples.js).
export const CERTIDOES_AUTOMATICAS = [
  "certidao_federal",
  "certidao_fgts",
  "certidao_trabalhista",
];

function situacaoDaCertidao(certidao, hoje) {
  if (certidao.situacao !== "regular") {
    return {
      estado: "pendencia",
      texto:
        "Com pendência (certidão positiva). Resolva no órgão antes de licitar.",
    };
  }

  if (!certidao.validade) return { estado: "regular", texto: "Regular" };

  if (certidao.validade < DIA_ISO.format(hoje)) {
    return {
      estado: "vencida",
      texto: `Vencida em ${dataBrasileira(certidao.validade)}`,
    };
  }

  return {
    estado: "regular",
    texto: `Regular, vale até ${dataBrasileira(certidao.validade)}`,
  };
}

// certidoes: { certidoes, consultando, falhas, erro }, do que veio da API
// (GET .../oportunidades e POST .../certidoes).
function resumoDasCertidoes(
  { certidoes = {}, consultando = false, falhas = {}, erro = null },
  hoje,
) {
  const itens = CERTIDOES_AUTOMATICAS.map((documento) => {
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
      nome: documentos.DOCUMENTOS[documento].nome,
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
      contadorDoFunil(funil),
      contadorDeDocumentos(documentos),
    ],
  };
}
