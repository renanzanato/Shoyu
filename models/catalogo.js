// Catálogo unificado de editais no servidor (issue #31).
//
// Concentra num único módulo profundo a validação de filtros, a hidratação
// em banco (itens, atos da compra, avisos, Confirmação na origem, Garantia
// e exigências lidas) e as regras de Elegibilidade, Garantia (3 horas) e
// validade da Confirmação na origem. Busca pública, Oportunidades, detalhe
// do edital e exclusões/cobertura do monitoramento derivam das mesmas
// regras internas, sem duplicação entre SQL e JavaScript e sem vazar
// constantes ou expressões internas entre módulos.

const database = require("../infra/database.js");
const arquivoPrincipal = require("./arquivo-principal.js");
const faseNaOrigem = require("./fase-na-origem.js");
const participacao = require("./participacao.js");
const plataformas = require("./plataformas.js");
const { exigenciasParaLista } = require("./prontidao.js");
const ramo = require("./ramo.js");

// ---------------------------------------------------------------------
// Regras canônicas internas (Garantia, Confirmação na origem e Elegibilidade)

// Por quantas horas a conferência de um edital no PNCP vale como Garantia.
// A coleta incremental roda de hora em hora: 3 horas aguentam duas falhas
// seguidas.
const HORAS_DE_GARANTIA = 3;
const HORA_MS = 60 * 60 * 1000;

// Validade da Confirmação na origem por estado:
// - "aceitando" e "suspensa" valem pouco (mesma janela da Garantia do PNCP);
// - fase que já passou da recepção (disputa, habilitação, homologado...)
//   vale por dias para uma falha transitória não devolver o edital ao feed.
const HORAS_ACEITANDO = HORAS_DE_GARANTIA;
const HORAS_SUSPENSA = HORAS_DE_GARANTIA;
const DIAS_ENCERRADA = 7;

const TEXTOS = {
  aberto: "Aberto para nova proposta",
  pre_qualificacao_a_confirmar: "Pré-qualificação a confirmar",
  restrito_a_convocados: "Restrito a convocados",
  prazo_encerrado: "Prazo de nova proposta encerrado",
  suspensa: "Licitação suspensa",
  nao_confirmado: "Não confirmado como aberto",
};

const PREGAO_ELETRONICO = 6;
const CREDENCIAMENTO = 12;

// situacaoCompraId do PNCP.
const REVOGADA = 2;
const ANULADA = 3;
const SUSPENSA = 4;
const SITUACOES_SEM_PROPOSTA = [REVOGADA, ANULADA, SUSPENSA];

// Nas modalidades com disputa (modalidadeId do PNCP: leilão, concurso,
// concorrência, pregão e dispensa), um prazo de proposta de 9 meses ou mais
// é data digitada errada. Credenciamento, pré-qualificação, manifestação de
// interesse e inexigibilidade ficam abertos por anos de verdade.
const MESES_DE_PRAZO_IMPOSSIVEL = 9;
const MODALIDADES_COM_DISPUTA = [1, 3, 4, 5, 6, 7, 8, 13];

// Os sinais no texto do edital, procurados frase a frase, sem acentos.
const CONVOCADOS =
  /propostas? (ajustada|readequada)|(somente|apenas|exclusiv\w*)\b[^.]{0,60}\bconvocad|licitantes? convocad/;
const PRE_ANALISE = /pre.?analise/;
const PRE_QUALIFICACAO = /pre.?qualifica(da|do|cao)/;

// Os avisos (arquivos do PNCP), pelo título.
const TIPOS_DE_AVISO = [
  { tipo: "revogacao", nome: "revogação", padrao: /revoga/ },
  { tipo: "revogacao", nome: "anulação", padrao: /anula/ },
  { tipo: "suspensao", nome: "suspensão", padrao: /suspens/ },
  { tipo: "suspensao", nome: "adiamento", padrao: /adiament/ },
  { tipo: "alteracao", nome: "reabertura", padrao: /reabert/ },
  { tipo: "alteracao", nome: "republicação", padrao: /republica/ },
  { tipo: "alteracao", nome: "retificação", padrao: /retifica/ },
  { tipo: "alteracao", nome: "prorrogação", padrao: /prorroga/ },
  { tipo: "alteracao", nome: "errata", padrao: /errata/ },
  { tipo: "alteracao", nome: "adendo", padrao: /adendo/ },
  { tipo: "alteracao", nome: "alteração", padrao: /alteraca/ },
];

const DATA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatarData(momento) {
  return DATA.format(new Date(momento));
}

function formatarDataHora(momento) {
  return `${formatarData(momento)} às ${HORA.format(new Date(momento))}`;
}

function semAcentos(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-_]+/g, " ");
}

function mesesDepois(momento, meses) {
  const depois = new Date(momento);

  depois.setUTCMonth(depois.getUTCMonth() + meses);

  return depois;
}

// "2026-06-08" (dia, sem hora) -> "08/06/2026".
function dataDoDia(dia) {
  const [ano, mes, numero] = String(dia).slice(0, 10).split("-");

  return `${numero}/${mes}/${ano}`;
}

// ---------------------------------------------------------------------
// Confirmação na origem (regras puras com relógio injetável)

// Até quando vale a confirmação { estado, fase } feita em `confirmadoEm`.
// null se não é confirmação. O "aceitando" vale as 3 h inteiras mesmo que
// o prazo da plataforma acabe antes: é esse prazo, ainda confirmado, que
// fecha o edital.
function validoAte({ estado, fase }, confirmadoEm) {
  const desde = new Date(confirmadoEm).getTime();

  if (estado === "aceitando") {
    return new Date(desde + HORAS_ACEITANDO * HORA_MS);
  }

  if (estado === "nao_aceitando" && fase === "suspensa") {
    return new Date(desde + HORAS_SUSPENSA * HORA_MS);
  }

  if (estado === "nao_aceitando") {
    return new Date(desde + DIAS_ENCERRADA * 24 * HORA_MS);
  }

  return null;
}

function naoConfirmadoNaOrigem(motivo, extra = {}) {
  return {
    estado: "nao_confirmado",
    fase: "desconhecida",
    texto: null,
    encerramento: null,
    fonte: null,
    confirmadoEm: null,
    validoAte: null,
    motivo,
    explicacao: faseNaOrigem.explicar(motivo),
    ...extra,
  };
}

// O estado do edital na plataforma de origem em `agora`.
function estadoNaOrigem(edital, conferencia, agora = new Date()) {
  const fora = faseNaOrigem.semIntegracao(edital?.link_sistema_origem);

  if (fora) {
    return naoConfirmadoNaOrigem(fora.motivo, { plataforma: fora.plataforma });
  }

  const plataforma = faseNaOrigem.plataforma(edital.link_sistema_origem).nome;
  const ultimaTentativa =
    conferencia?.tentativa_resultado &&
    conferencia.tentativa_resultado !== "confirmado"
      ? conferencia.tentativa_resultado
      : null;

  if (
    !conferencia?.confirmado_em ||
    !["aceitando", "nao_aceitando"].includes(conferencia.estado)
  ) {
    return naoConfirmadoNaOrigem(ultimaTentativa ?? "nao_conferido", {
      plataforma,
      texto: conferencia?.texto ?? null,
    });
  }

  const confirmadoEm = new Date(conferencia.confirmado_em);
  const valido = conferencia.valido_ate
    ? new Date(conferencia.valido_ate)
    : validoAte(conferencia, confirmadoEm);

  if (!valido || valido < agora) {
    return naoConfirmadoNaOrigem("confirmacao_vencida", {
      plataforma,
      ultimaTentativa,
    });
  }

  const atualizadoNoPncp = edital.data_atualizacao_global
    ? new Date(edital.data_atualizacao_global)
    : null;

  if (atualizadoNoPncp && atualizadoNoPncp > confirmadoEm) {
    return naoConfirmadoNaOrigem("republicado_no_pncp", { plataforma });
  }

  return {
    estado: conferencia.estado,
    fase: conferencia.fase,
    texto: conferencia.texto,
    encerramento: conferencia.encerramento
      ? new Date(conferencia.encerramento)
      : null,
    fonte: {
      nome: plataformas.nome(conferencia.plataforma),
      link: conferencia.url,
    },
    confirmadoEm,
    validoAte: valido,
    motivo: conferencia.motivo ?? null,
    explicacao: faseNaOrigem.explicar(conferencia.motivo),
    plataforma,
  };
}

function descreverOrigem(origem) {
  if (
    !["aceitando", "nao_aceitando", "nao_confirmado"].includes(origem?.estado)
  ) {
    return null;
  }

  if (origem.estado === "nao_confirmado") {
    const onde = origem.plataforma ? ` (${origem.plataforma})` : "";
    const porque = origem.explicacao ? `: ${origem.explicacao}` : "";

    return `Fase na plataforma de origem não confirmada${onde}${porque}.`;
  }

  const fase = `“${origem.texto}”`;
  const quando = formatarDataHora(origem.confirmadoEm);

  if (origem.estado === "aceitando") {
    return `Confirmado no ${origem.fonte.nome} em ${quando}: ${fase}, recebendo propostas.`;
  }

  return `Confirmado no ${origem.fonte.nome} em ${quando}: ${fase}, não aceita proposta nova.`;
}

function resumoDaOrigem(origem) {
  if (!origem) return null;

  return {
    estado: origem.estado,
    descricao: descreverOrigem(origem),
    fonte: origem.fonte ?? null,
    confirmadoEm: origem.confirmadoEm ?? null,
    motivo: origem.motivo ?? null,
  };
}

// ---------------------------------------------------------------------
// Elegibilidade e Garantia (regras puras com relógio injetável)

function noEscopo(edital) {
  return (
    edital.modalidade_id === PREGAO_ELETRONICO &&
    plataformas.identificar(edital.link_sistema_origem)?.id === "compras_gov"
  );
}

function linkNoPncp({ orgao_cnpj, ano_compra, sequencial_compra }) {
  if (
    [orgao_cnpj, ano_compra, sequencial_compra].some((parte) => parte == null)
  ) {
    return null;
  }

  return `https://pncp.gov.br/app/editais/${orgao_cnpj}/${ano_compra}/${sequencial_compra}`;
}

function linksDoEdital(dados) {
  const linkPncp = linkNoPncp(dados);

  return {
    link_original:
      participacao.linkValido(dados.link_sistema_origem) ?? linkPncp,
    link_pncp: linkPncp,
  };
}

function fonteDoPncp(edital) {
  return {
    nome: "PNCP",
    link: `https://pncp.gov.br/app/editais/${edital.orgao_cnpj}/${edital.ano_compra}/${edital.sequencial_compra}`,
  };
}

function fonteDoAviso(aviso) {
  return {
    nome: `Aviso publicado no PNCP em ${formatarData(aviso.data_publicacao_pncp)}`,
    link: aviso.url,
  };
}

function frase(edital, padrao) {
  const textos = [edital.objeto_compra, edital.informacao_complementar];

  for (const texto of textos) {
    if (!texto) continue;

    for (const pedaco of String(texto).split(/(?<=[.!?;])\s+|\n+/)) {
      if (padrao.test(semAcentos(pedaco))) return pedaco.trim();
    }
  }

  return null;
}

function classificarAvisos(avisos) {
  return avisos
    .map((aviso) => {
      const titulo = semAcentos(aviso.titulo ?? "");
      const tipo = TIPOS_DE_AVISO.find(({ padrao }) => padrao.test(titulo));

      return tipo ? { ...aviso, ...tipo } : null;
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        new Date(b.data_publicacao_pncp) - new Date(a.data_publicacao_pncp),
    );
}

function decisao(status, edital, { motivo, fonte, trecho = null }) {
  return {
    status,
    texto: TEXTOS[status],
    motivo,
    fonte: fonte ?? fonteDoPncp(edital),
    trecho,
    portal: edital.link_sistema_origem,
  };
}

function linkDoAto({ tipo, numero_controle_pncp: numero }) {
  const partes = /^(\d{14})-\d-(\d+)\/(\d{4})(?:-(\d+))?$/.exec(numero ?? "");

  if (!partes) return "https://pncp.gov.br/app";

  const [, cnpj, sequencial, ano, sequencialDaAta] = partes;

  return tipo === "ata"
    ? `https://pncp.gov.br/app/atas/${cnpj}/${ano}/${Number(sequencial)}/${Number(sequencialDaAta)}`
    : `https://pncp.gov.br/app/contratos/${cnpj}/${ano}/${Number(sequencial)}`;
}

function conferirAtoDaCompra(edital) {
  const ato = edital.ato_da_compra;

  if (!ato || !MODALIDADES_COM_DISPUTA.includes(edital.modalidade_id)) {
    return null;
  }

  const ata = ato.tipo === "ata";
  const assinatura = ato.data_assinatura
    ? `, ${ata ? "assinada" : "assinado"} em ${dataDoDia(ato.data_assinatura)}`
    : "";
  const fornecedor = !ata && ato.fornecedor ? ` com ${ato.fornecedor}` : "";
  const motivo = `O PNCP já tem ${ata ? "a ata de registro de preço" : "o contrato"} desta licitação${assinatura}${fornecedor}: a disputa já aconteceu.`;

  return decisao("prazo_encerrado", edital, {
    motivo,
    fonte: {
      nome: ata ? "Ata no PNCP" : "Contrato no PNCP",
      link: linkDoAto(ato),
    },
  });
}

// Os fatos do PNCP que fecham a licitação: nem a origem desfaz.
function fatosDoPncp(edital, reconhecidos) {
  const doTipo = (tipo) => reconhecidos.find((aviso) => aviso.tipo === tipo);
  const situacao = edital.situacao_compra_id;

  if (situacao === REVOGADA || situacao === ANULADA) {
    const nome = situacao === REVOGADA ? "revogada" : "anulada";

    return decisao("prazo_encerrado", edital, {
      motivo: `O PNCP informa que a licitação foi ${nome}: não recebe mais propostas.`,
      trecho: doTipo("revogacao")?.titulo ?? null,
    });
  }

  if (situacao === SUSPENSA) {
    return decisao("suspensa", edital, {
      motivo:
        "O PNCP informa que a licitação está suspensa: não recebe propostas até ser reaberta.",
      trecho: doTipo("suspensao")?.titulo ?? null,
    });
  }

  const ato = conferirAtoDaCompra(edital);

  if (ato) return ato;

  const comResultado = Number(edital.itens_com_resultado ?? 0);
  const credenciamento = edital.modalidade_id === CREDENCIAMENTO;

  if (comResultado > 0 && !credenciamento) {
    const itens = comResultado === 1 ? "1 item" : `${comResultado} itens`;

    return decisao("prazo_encerrado", edital, {
      motivo: `O PNCP já tem resultado para ${itens} desta licitação: a disputa já aconteceu.`,
    });
  }

  const totalDeItens = Number(edital.total_itens ?? 0);

  if (
    totalDeItens > 0 &&
    Number(edital.itens_em_andamento ?? 0) === 0 &&
    !(credenciamento && comResultado > 0)
  ) {
    return decisao("prazo_encerrado", edital, {
      motivo:
        totalDeItens === 1
          ? "O único item desta licitação não está em andamento no PNCP: foi cancelado, deserto ou fracassado."
          : `Nenhum dos ${totalDeItens} itens desta licitação está em andamento no PNCP: foram cancelados, desertos ou fracassados.`,
    });
  }

  return null;
}

// Os prazos do PNCP: a origem, quando confirmada, vale antes deles.
function prazosDoPncp(edital, agora) {
  const comDisputa = MODALIDADES_COM_DISPUTA.includes(edital.modalidade_id);
  const encerramento = edital.data_encerramento_proposta
    ? new Date(edital.data_encerramento_proposta)
    : null;

  if (encerramento && encerramento < agora) {
    return decisao("prazo_encerrado", edital, {
      motivo: `O recebimento de propostas terminou em ${formatarDataHora(encerramento)} (horário de Brasília).`,
    });
  }

  if (edital.data_abertura_proposta) {
    const abertura = new Date(edital.data_abertura_proposta);

    if (abertura > agora) {
      return decisao("prazo_encerrado", edital, {
        motivo: `O recebimento de propostas começa em ${formatarDataHora(abertura)} (horário de Brasília).`,
      });
    }
  }

  if (!encerramento && !comDisputa) return null;

  if (!encerramento) {
    return decisao("nao_confirmado", edital, {
      motivo:
        "O PNCP não informa o prazo para enviar propostas: sem prazo, o Shoyu não garante que está aberto.",
    });
  }

  if (
    comDisputa &&
    edital.data_abertura_proposta &&
    encerramento >=
      mesesDepois(edital.data_abertura_proposta, MESES_DE_PRAZO_IMPOSSIVEL)
  ) {
    return decisao("nao_confirmado", edital, {
      motivo: `O PNCP diz que as propostas são recebidas de ${formatarData(edital.data_abertura_proposta)} a ${formatarData(encerramento)}. Nenhuma licitação desta modalidade fica ${MESES_DE_PRAZO_IMPOSSIVEL} meses ou mais recebendo propostas: a data está errada no PNCP.`,
    });
  }

  return null;
}

function conferidoNaOrigemEm(origem) {
  return `Confirmado em ${formatarDataHora(origem.confirmadoEm)}.`;
}

function conferirNaOrigem(edital, agora, origem) {
  if (!origem || !["aceitando", "nao_aceitando"].includes(origem.estado)) {
    return null;
  }

  const fonte = origem.fonte;
  const fase = `No ${fonte.nome}, a fase é “${origem.texto}”`;
  const comDecisao = (status, motivo) =>
    decisao(status, edital, { motivo, fonte, trecho: origem.texto });
  const encerramento = origem.encerramento
    ? new Date(origem.encerramento)
    : null;

  if (origem.estado === "nao_aceitando" && origem.fase === "suspensa") {
    return comDecisao(
      "suspensa",
      `${fase}: não recebe propostas até ser reaberta. ${conferidoNaOrigemEm(origem)}`,
    );
  }

  if (
    origem.estado === "nao_aceitando" &&
    origem.motivo === "prazo_da_plataforma_passou" &&
    encerramento
  ) {
    return comDecisao(
      "prazo_encerrado",
      `${fase}, mas o recebimento de propostas terminou em ${formatarDataHora(encerramento)} (horário de Brasília). ${conferidoNaOrigemEm(origem)}`,
    );
  }

  if (origem.estado === "nao_aceitando") {
    return comDecisao(
      "prazo_encerrado",
      `${fase}: não recebe mais propostas. ${conferidoNaOrigemEm(origem)}`,
    );
  }

  if (!encerramento) {
    return comDecisao("aberto", `${fase}. ${conferidoNaOrigemEm(origem)}`);
  }

  if (encerramento < agora) {
    return comDecisao(
      "prazo_encerrado",
      `${fase}, mas o recebimento de propostas terminou em ${formatarDataHora(encerramento)} (horário de Brasília). ${conferidoNaOrigemEm(origem)}`,
    );
  }

  const partes = [
    `${fase}, com propostas até ${formatarDataHora(encerramento)} (horário de Brasília).`,
  ];
  const doPncp = edital.data_encerramento_proposta
    ? new Date(edital.data_encerramento_proposta)
    : null;

  // Um minuto de folga: o PNCP às vezes guarda 11:59:59.
  if (doPncp && Math.abs(doPncp - encerramento) >= 60 * 1000) {
    partes.push(
      `O PNCP diz ${formatarDataHora(doPncp)}; vale o prazo da plataforma.`,
    );
  }

  partes.push(conferidoNaOrigemEm(origem));

  return comDecisao("aberto", partes.join(" "));
}

function decidir(
  edital,
  {
    agora = new Date(),
    avisos = [],
    preQualificacaoConfirmada = false,
    origem = null,
  } = {},
) {
  const reconhecidos = classificarAvisos(avisos);
  const impedimento =
    fatosDoPncp(edital, reconhecidos) ??
    conferirNaOrigem(edital, agora, origem) ??
    prazosDoPncp(edital, agora);

  if (impedimento) return impedimento;
  if (!noEscopo(edital)) return null;

  const doTipo = (tipo) => reconhecidos.find((aviso) => aviso.tipo === tipo);
  const atualizadoEm = edital.data_atualizacao
    ? new Date(edital.data_atualizacao)
    : null;
  const depoisDaAtualizacao = (aviso) =>
    atualizadoEm === null ||
    new Date(aviso.data_publicacao_pncp) > atualizadoEm;
  const encerramento = new Date(edital.data_encerramento_proposta);

  const revogacao = doTipo("revogacao");

  if (revogacao) {
    return decisao("prazo_encerrado", edital, {
      motivo: `Há um aviso de ${revogacao.nome} publicado no PNCP em ${formatarData(revogacao.data_publicacao_pncp)}: a licitação não recebe mais propostas, ainda que a situação no PNCP não tenha sido atualizada.`,
      fonte: fonteDoAviso(revogacao),
      trecho: revogacao.titulo,
    });
  }

  const convocados = frase(edital, CONVOCADOS);

  if (convocados) {
    return decisao("restrito_a_convocados", edital, {
      motivo:
        "O prazo é para a proposta ajustada ou os documentos de quem já foi convocado, não para uma proposta nova.",
      trecho: convocados,
    });
  }

  const preAnalise = frase(edital, PRE_ANALISE);

  if (preAnalise) {
    return decisao("nao_confirmado", edital, {
      motivo:
        "O edital fala em pré-análise, que não diz sozinha em que etapa a licitação está: o Shoyu não garante que ainda recebe propostas iniciais.",
      trecho: preAnalise,
    });
  }

  const novoAviso = reconhecidos.find(
    (aviso) => aviso.tipo !== "revogacao" && depoisDaAtualizacao(aviso),
  );

  if (novoAviso?.tipo === "suspensao") {
    return decisao("suspensa", edital, {
      motivo: `Há um aviso de ${novoAviso.nome} publicado no PNCP em ${formatarData(novoAviso.data_publicacao_pncp)}, depois da última atualização do prazo: a licitação não recebe propostas até ser reaberta.`,
      fonte: fonteDoAviso(novoAviso),
      trecho: novoAviso.titulo,
    });
  }

  if (novoAviso) {
    return decisao("nao_confirmado", edital, {
      motivo: `Há um aviso de ${novoAviso.nome} publicado no PNCP em ${formatarData(novoAviso.data_publicacao_pncp)}, depois da última atualização do prazo: o prazo do PNCP pode não valer mais.`,
      fonte: fonteDoAviso(novoAviso),
      trecho: novoAviso.titulo,
    });
  }

  const preQualificacao = frase(edital, PRE_QUALIFICACAO);

  if (preQualificacao && !preQualificacaoConfirmada) {
    return decisao("pre_qualificacao_a_confirmar", edital, {
      motivo:
        "Só entram as empresas pré-qualificadas. Confirme que a sua empresa foi pré-qualificada para este edital.",
      trecho: preQualificacao,
    });
  }

  const anterior = reconhecidos.find((aviso) => aviso.tipo !== "revogacao");
  const partes = [
    `O PNCP informa que o recebimento de propostas vai até ${formatarDataHora(encerramento)} (horário de Brasília).`,
  ];

  if (anterior) {
    partes.push(
      `O prazo foi atualizado no PNCP depois do aviso de ${anterior.nome} de ${formatarData(anterior.data_publicacao_pncp)}.`,
    );
  }

  if (preQualificacao) {
    partes.push("Pré-qualificação confirmada pela empresa.");
  }

  return decisao("aberto", edital, {
    motivo: partes.join(" "),
    trecho: anterior?.titulo ?? (preQualificacao || null),
  });
}

function avaliarElegibilidade(edital, opcoes = {}) {
  const decisaoTomada = decidir(edital, opcoes);

  if (decisaoTomada === null || !opcoes.origem) return decisaoTomada;

  return { ...decisaoTomada, origem: resumoDaOrigem(opcoes.origem) };
}

function abertaNaOrigemEmMemoria(origem, agora) {
  return (
    origem?.estado === "aceitando" &&
    (origem.encerramento === null || new Date(origem.encerramento) >= agora)
  );
}

function conferenciaRecenteNoPncp(linha, agora) {
  if (!linha.conferido_em) return false;

  const limite = new Date(agora.getTime() - HORAS_DE_GARANTIA * HORA_MS);
  const conferidoEm = new Date(linha.conferido_em);
  const encerramento = linha.data_encerramento_proposta
    ? new Date(linha.data_encerramento_proposta)
    : null;

  return (
    conferidoEm >= limite && (encerramento === null || encerramento >= agora)
  );
}

// Avalia uma única vez Elegibilidade, Confirmação na origem, prazo efetivo
// e Garantia de uma linha hidratada do banco.
function avaliarLinha(linha, agora = new Date()) {
  const naOrigem = estadoNaOrigem(linha, linha.origem ?? null, agora);
  const decisaoTomada = exports.avaliarElegibilidade(linha, {
    agora,
    avisos: linha.avisos ?? [],
    origem: naOrigem,
  });
  const dataEncerramentoProposta =
    naOrigem.estado === "aceitando" && naOrigem.encerramento
      ? naOrigem.encerramento
      : linha.data_encerramento_proposta;
  const confirmacaoNaOrigem = resumoDaOrigem(naOrigem);
  const temConferencia =
    abertaNaOrigemEmMemoria(naOrigem, agora) ||
    conferenciaRecenteNoPncp(linha, agora);
  const semImpedimento =
    decisaoTomada === null || decisaoTomada.status === "aberto";

  return {
    elegibilidade: decisaoTomada,
    confirmacaoNaOrigem,
    dataEncerramentoProposta,
    garantia: {
      valida: temConferencia && semImpedimento,
      horas: HORAS_DE_GARANTIA,
      conferido_em: linha.conferido_em ?? null,
    },
  };
}

// ---------------------------------------------------------------------
// Predicados SQL internos (derivados das mesmas constantes acima)

const PLATAFORMA_DO_LINK = plataformas.expressaoSqlDaPlataforma(
  "link_sistema_origem",
);

const CONFIRMACAO_NA_ORIGEM_VALIDA = `
  conferencias_na_origem.estado IN ('aceitando', 'nao_aceitando')
  AND conferencias_na_origem.confirmado_em IS NOT NULL
  AND conferencias_na_origem.valido_ate >= now()
  AND (
    editais.data_atualizacao_global IS NULL
    OR editais.data_atualizacao_global <= conferencias_na_origem.confirmado_em
  )
`;

const VALIDA_NA_ORIGEM = `
  conferencias_na_origem.edital_id = editais.id
  AND ${CONFIRMACAO_NA_ORIGEM_VALIDA}
`;

function daOrigem(coluna) {
  return `(
    SELECT conferencias_na_origem.${coluna}
    FROM conferencias_na_origem
    WHERE ${VALIDA_NA_ORIGEM}
  )`;
}

const FASE_NA_ORIGEM = daOrigem("fase");
const ENCERRAMENTO_NA_ORIGEM = daOrigem("encerramento");
const ABERTA_NA_ORIGEM = `coalesce(
  ${FASE_NA_ORIGEM} = 'aberta'
    AND (${ENCERRAMENTO_NA_ORIGEM} IS NULL OR ${ENCERRAMENTO_NA_ORIGEM} >= now()),
  false
)`;

// Garantia de conferência: confirmação válida "aceitando" na origem ou
// prazo do PNCP aberto com conferência nas últimas HORAS_DE_GARANTIA.
const CONDICAO_DE_ABERTO = `(
  ${ABERTA_NA_ORIGEM}
  OR (
    (data_encerramento_proposta IS NULL OR data_encerramento_proposta >= now())
    AND EXISTS (
      SELECT 1 FROM conferencias
      WHERE conferencias.edital_id = editais.id
        AND conferencias.conferido_em >= now() - interval '${HORAS_DE_GARANTIA} hours'
    )
  )
)`;

function semAcentosEmSql(coluna) {
  return `lower(unaccent(coalesce(${coluna}, '')))`;
}

function padraoDeAvisosSql(tipos) {
  return TIPOS_DE_AVISO.filter(({ tipo }) => tipos.includes(tipo))
    .map(({ padrao }) => padrao.source)
    .join("|");
}

const NO_ESCOPO_DO_COMPRAS_GOV = `(
  modalidade_id = ${PREGAO_ELETRONICO}
  AND (${PLATAFORMA_DO_LINK}) = 'compras_gov'
)`;

const SEM_ATO_DA_COMPRA = `(
  modalidade_id IS NULL
  OR modalidade_id NOT IN (${MODALIDADES_COM_DISPUTA.join(", ")})
  OR NOT EXISTS (
    SELECT 1 FROM atos_da_compra
    WHERE atos_da_compra.numero_controle_pncp_compra = editais.numero_controle_pncp
      AND NOT atos_da_compra.cancelado
  )
)`;

const SITUACAO_QUE_ACEITA = `(
  situacao_compra_id IS NULL
  OR situacao_compra_id NOT IN (${SITUACOES_SEM_PROPOSTA.join(", ")})
)`;

const SEM_ITEM_COM_RESULTADO = `(
  modalidade_id IS NOT DISTINCT FROM ${CREDENCIAMENTO}
  OR NOT EXISTS (
    SELECT 1 FROM itens
    WHERE itens.edital_id = editais.id
      AND (itens.dados_pncp->>'temResultado')::boolean
  )
)`;

const ALGUM_ITEM_EM_ANDAMENTO = `(
  NOT EXISTS (SELECT 1 FROM itens WHERE itens.edital_id = editais.id)
  OR EXISTS (
    SELECT 1 FROM itens
    WHERE itens.edital_id = editais.id
      AND (
        coalesce(itens.dados_pncp->>'situacaoCompraItem', '1') = '1'
        OR (
          modalidade_id = ${CREDENCIAMENTO}
          AND (itens.dados_pncp->>'temResultado')::boolean
        )
      )
  )
)`;

const FATOS_DO_PNCP = `(
  ${SEM_ATO_DA_COMPRA}
  AND ${SITUACAO_QUE_ACEITA}
  AND ${SEM_ITEM_COM_RESULTADO}
  AND ${ALGUM_ITEM_EM_ANDAMENTO}
)`;

const NADA_FECHOU_NA_ORIGEM = `(
  coalesce(${FASE_NA_ORIGEM}, '') NOT IN ('encerrada', 'suspensa')
  AND NOT coalesce(
    ${FASE_NA_ORIGEM} = 'aberta' AND ${ENCERRAMENTO_NA_ORIGEM} < now(),
    false
  )
)`;

const JA_ABRIU_NO_PNCP = `(
  data_abertura_proposta IS NULL
  OR data_abertura_proposta <= now()
)`;

const TEM_PRAZO_SE_TEM_DISPUTA = `(
  data_encerramento_proposta IS NOT NULL
  OR modalidade_id IS NULL
  OR modalidade_id NOT IN (${MODALIDADES_COM_DISPUTA.join(", ")})
)`;

const PRAZO_PLAUSIVEL = `NOT (
  modalidade_id IN (${MODALIDADES_COM_DISPUTA.join(", ")})
  AND data_abertura_proposta IS NOT NULL
  AND data_encerramento_proposta
    >= data_abertura_proposta + interval '${MESES_DE_PRAZO_IMPOSSIVEL} months'
)`;

const SEM_AVISO_DO_COMPRAS_GOV = `NOT (
  ${NO_ESCOPO_DO_COMPRAS_GOV}
  AND (
    ${semAcentosEmSql("objeto_compra")} || ' ' || ${semAcentosEmSql("informacao_complementar")}
      ~ '${PRE_ANALISE.source}'
    OR EXISTS (
      SELECT 1 FROM arquivos
      WHERE arquivos.edital_id = editais.id
        AND (
          ${semAcentosEmSql("arquivos.titulo")} ~ '${padraoDeAvisosSql(["revogacao"])}'
          OR (
            ${semAcentosEmSql("arquivos.titulo")} ~ '${padraoDeAvisosSql(["suspensao", "alteracao"])}'
            AND (
              editais.data_atualizacao IS NULL
              OR arquivos.data_publicacao_pncp > editais.data_atualizacao
            )
          )
        )
    )
  )
)`;

const PRAZOS_E_AVISOS_DO_PNCP = `(
  ${JA_ABRIU_NO_PNCP}
  AND ${TEM_PRAZO_SE_TEM_DISPUTA}
  AND ${PRAZO_PLAUSIVEL}
  AND ${SEM_AVISO_DO_COMPRAS_GOV}
)`;

const ABERTA_SEGUNDO_A_ORIGEM = `${FASE_NA_ORIGEM} IS NOT DISTINCT FROM 'aberta'`;

const CONDICAO_SEM_IMPEDIMENTO = `(
  ${FATOS_DO_PNCP}
  AND ${NADA_FECHOU_NA_ORIGEM}
  AND (${ABERTA_SEGUNDO_A_ORIGEM} OR ${PRAZOS_E_AVISOS_DO_PNCP})
)`;

function naoPassa(fragmento) {
  return `NOT coalesce(${fragmento}, false)`;
}

function naoPassaSemOrigemAberta(fragmento) {
  return `(NOT (${ABERTA_SEGUNDO_A_ORIGEM}) AND ${naoPassa(fragmento)})`;
}

// Ordem canônica dos Motivos de exclusão: o primeiro que dispara retira do feed.
const MOTIVOS_DE_EXCLUSAO = [
  ["sem_conferencia_recente", naoPassa(CONDICAO_DE_ABERTO)],
  ["ato_da_compra", naoPassa(SEM_ATO_DA_COMPRA)],
  ["situacao_da_compra", naoPassa(SITUACAO_QUE_ACEITA)],
  ["item_com_resultado", naoPassa(SEM_ITEM_COM_RESULTADO)],
  ["sem_item_em_andamento", naoPassa(ALGUM_ITEM_EM_ANDAMENTO)],
  ["fechou_na_origem", naoPassa(NADA_FECHOU_NA_ORIGEM)],
  ["ainda_nao_abriu", naoPassaSemOrigemAberta(JA_ABRIU_NO_PNCP)],
  ["sem_prazo", naoPassaSemOrigemAberta(TEM_PRAZO_SE_TEM_DISPUTA)],
  ["prazo_implausivel", naoPassaSemOrigemAberta(PRAZO_PLAUSIVEL)],
  ["aviso_compras_gov", naoPassaSemOrigemAberta(SEM_AVISO_DO_COMPRAS_GOV)],
];

const PRAZO_ABERTO_EM_ALGUMA_FONTE = `(
  ${ABERTA_NA_ORIGEM}
  OR data_encerramento_proposta IS NULL
  OR data_encerramento_proposta >= now()
)`;

// Editais que ainda podem virar Oportunidade olhando só os dados do cabeçalho
// e eventuais atos da compra já conhecidos: a Onda 2 de hidratação de detalhes
// (modo=detalhes) ignora o que já está excluído na entrada.
const ELEGIVEL_PELO_CABECALHO = `(
  ${SITUACAO_QUE_ACEITA}
  AND (
    editais.data_encerramento_proposta IS NULL
    OR editais.data_encerramento_proposta >= now()
  )
  AND ${TEM_PRAZO_SE_TEM_DISPUTA}
  AND coalesce(${PRAZO_PLAUSIVEL}, true)
  AND ${SEM_ATO_DA_COMPRA}
)`;

const PENDENTE_NA_FILA_DE_DETALHES = `(
  editais.detalhes_coletados_em IS NULL
  AND editais.orgao_cnpj IS NOT NULL
  AND editais.ano_compra IS NOT NULL
  AND editais.sequencial_compra IS NOT NULL
  AND ${ELEGIVEL_PELO_CABECALHO}
)`;

// Empresas pesquisadas recentemente (sem vínculo de usuário) mantêm seus ramos
// na fila prioritária de detalhes durante o ciclo semanal da coleta completa.
const DIAS_EMPRESA_RECENTE = 7;

// ---------------------------------------------------------------------
// Projeções SQL compartilhadas de hidratação

const ATO_DA_COMPRA = `(
  SELECT jsonb_build_object(
    'tipo', atos_da_compra.tipo,
    'numero_controle_pncp', atos_da_compra.numero_controle_pncp,
    'data_assinatura', atos_da_compra.data_assinatura,
    'fornecedor', atos_da_compra.fornecedor
  )
  FROM atos_da_compra
  WHERE atos_da_compra.numero_controle_pncp_compra = editais.numero_controle_pncp
    AND NOT atos_da_compra.cancelado
  ORDER BY atos_da_compra.data_assinatura DESC NULLS LAST
  LIMIT 1
) AS ato_da_compra`;

const ORIGEM_PARA_A_ELEGIBILIDADE = `(
  SELECT jsonb_build_object(
    'plataforma', conferencias_na_origem.plataforma,
    'url', conferencias_na_origem.url,
    'estado', conferencias_na_origem.estado,
    'fase', conferencias_na_origem.fase,
    'texto', conferencias_na_origem.texto,
    'encerramento', conferencias_na_origem.encerramento,
    'motivo', conferencias_na_origem.motivo,
    'confirmado_em', conferencias_na_origem.confirmado_em,
    'valido_ate', conferencias_na_origem.valido_ate,
    'conferido_em', conferencias_na_origem.conferido_em,
    'tentativa_resultado', conferencias_na_origem.tentativa_resultado
  )
  FROM conferencias_na_origem
  WHERE conferencias_na_origem.edital_id = editais.id
) AS origem`;

function lateralContagemDosItens(refEdital) {
  return `
    LEFT JOIN LATERAL (
      SELECT
        count(*) FILTER (WHERE (itens.dados_pncp->>'temResultado')::boolean)::int AS itens_com_resultado,
        count(*)::int AS total_itens,
        count(*) FILTER (WHERE coalesce(itens.dados_pncp->>'situacaoCompraItem', '1') = '1')::int AS itens_em_andamento
      FROM itens
      WHERE itens.edital_id = ${refEdital}.id
    ) AS contagem_itens ON true
  `;
}

function lateralAvisos(refEdital) {
  return `
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'titulo', arquivos.titulo,
          'url', arquivos.url,
          'data_publicacao_pncp', arquivos.data_publicacao_pncp
        )
        ORDER BY arquivos.sequencial_documento
      ) AS avisos
      FROM arquivos
      WHERE arquivos.edital_id = ${refEdital}.id
        AND ${refEdital}.modalidade_id = ${PREGAO_ELETRONICO}
    ) AS avisos ON true
  `;
}

function lateralArquivoPrincipal(refEdital) {
  return `
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'titulo', arquivos.titulo,
        'tipo_documento_nome', arquivos.tipo_documento_nome,
        'url', arquivos.url
      ) AS arquivo
      FROM arquivos
      WHERE arquivos.edital_id = ${refEdital}.id
      ORDER BY ${arquivoPrincipal.ordenacaoSql("arquivos")}
      LIMIT 1
    ) AS principal ON true
  `;
}

function lateralItensEncontrados(refEdital) {
  return `
    LEFT JOIN LATERAL (
      SELECT
        jsonb_agg(
          jsonb_build_object(
            'numero_item', numero_item,
            'descricao', descricao,
            'quantidade', quantidade,
            'unidade_medida', unidade_medida,
            'valor_unitario_estimado', valor_unitario_estimado
          )
          ORDER BY posicao
        ) AS itens
      FROM (
        SELECT
          itens.*,
          row_number() OVER (
            ORDER BY ts_rank(vetor, consulta.busca) DESC, itens.numero_item
          ) AS posicao
        FROM itens
        CROSS JOIN consulta
        CROSS JOIN LATERAL to_tsvector(
          'portuguese',
          texto_para_busca(itens.descricao)
        ) AS vetor
        WHERE itens.edital_id = ${refEdital}.id
          AND vetor @@ consulta.busca
      ) AS com_a_palavra
    ) AS encontrados ON true
  `;
}

// ---------------------------------------------------------------------
// Validação de filtros e utilitários

const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
];

const ESFERAS = ["F", "E", "M", "N"];

const NUMERO_COM_PONTO = /^\d+(\.\d+)?$/;
const NUMERO_NEGATIVO = /^-\d+(\.\d+)?$/;
const INTEIRO_POSITIVO = /^[1-9]\d*$/;
const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErroDeValidacao extends Error {
  constructor(erros) {
    super("Filtros inválidos.");

    this.name = "ErroDeValidacao";
    this.erros = erros;
  }
}

function validarValor(nome) {
  return (texto) => {
    if (NUMERO_NEGATIVO.test(texto)) {
      throw new Error(`O valor ${nome} não pode ser negativo.`);
    }

    if (!NUMERO_COM_PONTO.test(texto)) {
      throw new Error(
        `O valor ${nome} deve ser um número, com ponto nos centavos, como 1500.50.`,
      );
    }

    return Number(texto);
  };
}

const VALIDADORES = {
  palavra(texto) {
    if (texto.length < 2) {
      throw new Error("A palavra-chave precisa ter pelo menos 2 caracteres.");
    }

    if (texto.length > 100) {
      throw new Error("A palavra-chave pode ter no máximo 100 caracteres.");
    }

    return texto;
  },

  uf(texto) {
    const uf = texto.toUpperCase();

    if (!UFS.includes(uf)) {
      throw new Error(
        `A UF "${texto}" não existe. Use a sigla de um estado, como SP ou RJ.`,
      );
    }

    return uf;
  },

  codigo_ibge(texto) {
    if (!/^\d{7}$/.test(texto)) {
      throw new Error(
        "O código IBGE do município tem 7 dígitos, como 3550308.",
      );
    }

    return texto;
  },

  valor_min: validarValor("mínimo"),

  valor_max: validarValor("máximo"),

  incluir_sem_valor(texto) {
    if (texto !== "true" && texto !== "false") {
      throw new Error(
        "Use true para incluir ou false para esconder os editais sem valor informado.",
      );
    }

    return texto === "true";
  },

  prazo_dias(texto) {
    const dias = Number(texto);

    if (!INTEIRO_POSITIVO.test(texto) || dias > 365) {
      throw new Error(
        "O prazo deve ser um número inteiro de dias, de 1 a 365.",
      );
    }

    return dias;
  },

  modalidade(texto) {
    if (!INTEIRO_POSITIVO.test(texto)) {
      throw new Error(
        "A modalidade deve ser o código numérico do PNCP, como 6 (Pregão - Eletrônico) ou 8 (Dispensa).",
      );
    }

    return Number(texto);
  },

  esfera(texto) {
    const esfera = texto.toUpperCase();

    if (!ESFERAS.includes(esfera)) {
      throw new Error(
        `A esfera "${texto}" não existe. Use F (federal), E (estadual), M (municipal) ou N (não se aplica).`,
      );
    }

    return esfera;
  },

  ramo(texto) {
    if (!ramo.existe(texto)) {
      const ids = [...ramo.listar(), ramo.NAO_CLASSIFICADO].map(({ id }) => id);

      throw new Error(
        `O ramo "${texto}" não existe. Os ramos são: ${ids.join(", ")}.`,
      );
    }

    return texto;
  },
};

const FILTROS_ACEITOS = Object.keys(VALIDADORES);

function validar(entrada = {}) {
  const filtros = {};
  const erros = [];

  for (const nome of Object.keys(entrada)) {
    if (!FILTROS_ACEITOS.includes(nome)) {
      erros.push({
        filtro: nome,
        mensagem: `Filtro desconhecido. Os filtros aceitos são: ${FILTROS_ACEITOS.join(", ")}.`,
      });
    }
  }

  for (const nome of FILTROS_ACEITOS) {
    const bruto = entrada[nome];

    if (bruto === undefined || bruto === null) continue;

    if (Array.isArray(bruto)) {
      erros.push({ filtro: nome, mensagem: "Informe um valor só." });
      continue;
    }

    const texto = String(bruto).trim();

    if (texto === "") continue;

    try {
      filtros[nome] = VALIDADORES[nome](texto);
    } catch (erro) {
      erros.push({ filtro: nome, mensagem: erro.message });
    }
  }

  if (filtros.valor_min > filtros.valor_max) {
    erros.push({
      filtro: "valor_min",
      mensagem: "O valor mínimo não pode ser maior que o valor máximo.",
    });
  }

  if (erros.length > 0) throw new ErroDeValidacao(erros);

  const filtraPorValor =
    filtros.valor_min !== undefined || filtros.valor_max !== undefined;

  if (filtraPorValor && filtros.incluir_sem_valor === undefined) {
    filtros.incluir_sem_valor = true;
  }

  return filtros;
}

const COLUNAS_DO_RESUMO = [
  "id",
  "numero_controle_pncp",
  "objeto_compra",
  "modalidade_id",
  "modalidade_nome",
  "orgao_razao_social",
  "orgao_esfera_id",
  "unidade_uf_sigla",
  "unidade_municipio_nome",
  "unidade_codigo_ibge",
  "valor_total_estimado",
  "data_encerramento_proposta",
  "ramos",
];

const COLUNAS_DOS_LINKS = [
  "link_sistema_origem",
  "orgao_cnpj",
  "ano_compra",
  "sequencial_compra",
];

const COLUNAS_DA_ELEGIBILIDADE = [
  "situacao_compra_id",
  "data_abertura_proposta",
  "data_atualizacao",
  "data_atualizacao_global",
  "informacao_complementar",
];

const ITENS_ENCONTRADOS_POR_EDITAL = 3;
const LIMITE_DE_CANDIDATOS = 3000;

function consultaDosItens(palavra) {
  if (typeof palavra !== "string") return null;

  const termos = (palavra.match(/"[^"]*"|\S+/g) ?? []).filter(
    (termo) => !termo.startsWith("-") && termo.toLowerCase() !== "or",
  );

  return termos.length > 0 ? termos.join(" or ") : null;
}

function palavrasDaEmpresa(palavrasChave = []) {
  return palavrasChave
    .map((palavra) => palavra.trim())
    .filter((palavra) => palavra !== "");
}

function comNumeros(linha, colunas) {
  const convertida = { ...linha };

  for (const coluna of colunas) {
    if (convertida[coluna] !== null && convertida[coluna] !== undefined) {
      convertida[coluna] = Number(convertida[coluna]);
    }
  }

  return convertida;
}

function ramosComNome(ids) {
  return (ids ?? []).map((id) => ({ id, nome: ramo.nome(id) }));
}

function resumirEdital(
  linha,
  {
    arquivoPrincipal,
    itensEncontrados,
    ramos,
    dataEncerramentoProposta,
    elegibilidade,
  },
) {
  const resumo = {};
  const itens = (itensEncontrados ?? []).filter(
    (item) => !ramos.some((id) => ramo.contradizRamo(id, item.descricao)),
  );

  for (const coluna of COLUNAS_DO_RESUMO) resumo[coluna] = linha[coluna];

  return {
    ...resumo,
    valor_total_estimado:
      linha.valor_total_estimado === null
        ? null
        : Number(linha.valor_total_estimado),
    data_encerramento_proposta: dataEncerramentoProposta,
    ...linksDoEdital(linha),
    arquivo_principal: arquivoPrincipal ?? null,
    detalhes_coletados_em: linha.detalhes_coletados_em,
    itens_encontrados: itens.slice(0, ITENS_ENCONTRADOS_POR_EDITAL),
    total_itens_encontrados: itens.length,
    elegibilidade,
  };
}

// ---------------------------------------------------------------------
// Construção de condições de busca

function condicaoDaPalavra(parametro) {
  return `busca @@ websearch_to_tsquery('portuguese', texto_para_busca(${parametro}))`;
}

function novaConsulta() {
  const valores = [];

  return {
    condicoes: [CONDICAO_DE_ABERTO],
    valores,
    valor: (conteudo) => `$${valores.push(conteudo)}`,
  };
}

function montarCondicoes(filtros, consulta = novaConsulta()) {
  const { condicoes, valores, valor } = consulta;

  if (filtros.palavra !== undefined) {
    condicoes.push(condicaoDaPalavra(valor(filtros.palavra)));
  }

  if (filtros.uf !== undefined) {
    condicoes.push(`unidade_uf_sigla = ${valor(filtros.uf)}`);
  }

  if (filtros.codigo_ibge !== undefined) {
    condicoes.push(`unidade_codigo_ibge = ${valor(filtros.codigo_ibge)}`);
  }

  if (filtros.modalidade !== undefined) {
    condicoes.push(`modalidade_id = ${valor(filtros.modalidade)}`);
  }

  if (filtros.esfera !== undefined) {
    condicoes.push(`orgao_esfera_id = ${valor(filtros.esfera)}`);
  }

  if (filtros.ramo !== undefined) {
    condicoes.push(`ramos @> ARRAY[${valor(filtros.ramo)}]::text[]`);
  }

  if (filtros.prazo_dias !== undefined) {
    condicoes.push(
      `data_encerramento_proposta <= now() + make_interval(days => ${valor(filtros.prazo_dias)})`,
    );
  }

  const faixaDeValor = [];

  if (filtros.valor_min !== undefined) {
    faixaDeValor.push(`valor_total_estimado >= ${valor(filtros.valor_min)}`);
  }

  if (filtros.valor_max !== undefined) {
    faixaDeValor.push(`valor_total_estimado <= ${valor(filtros.valor_max)}`);
  }

  if (filtros.incluir_sem_valor === false) {
    faixaDeValor.push("valor_total_estimado IS NOT NULL");
  }

  if (faixaDeValor.length > 0) {
    const dentroDaFaixa = `(${faixaDeValor.join(" AND ")})`;

    condicoes.push(
      filtros.incluir_sem_valor === true
        ? `(${dentroDaFaixa} OR valor_total_estimado IS NULL)`
        : dentroDaFaixa,
    );
  }

  return { condicoes, valores };
}

function condicoesParaEmpresa(
  { ramos = [], ufs_de_interesse = [], palavras_chave = [] },
  { contatoId, filtros = {} },
) {
  const consulta = novaConsulta();
  const { condicoes, valores, valor } = consulta;
  const palavras = palavrasDaEmpresa(palavras_chave);

  const interesse = [];

  if (ramos.length > 0) {
    interesse.push(`ramos && ${valor(ramos)}::text[]`);
  }

  for (const palavra of palavras) {
    interesse.push(condicaoDaPalavra(valor(palavra)));
  }

  if (interesse.length === 0) return null;

  condicoes.push(`(${interesse.join(" OR ")})`);

  if (ufs_de_interesse.length > 0) {
    condicoes.push(
      `unidade_uf_sigla = ANY(${valor(ufs_de_interesse)}::text[])`,
    );
  }

  if (contatoId !== undefined) {
    condicoes.push(`
      NOT EXISTS (
        SELECT 1 FROM envios
        WHERE envios.edital_id = editais.id
          AND envios.contato_id = ${valor(contatoId)}
      )
    `);
  }

  montarCondicoes(filtros, consulta);

  const consultasDosItens = [...palavras, filtros.palavra]
    .map(consultaDosItens)
    .filter(Boolean);

  return {
    condicoes,
    valores,
    consultaDeItens:
      consultasDosItens.length > 0 ? consultasDosItens.join(" or ") : null,
    ramos,
  };
}

function blocoDeItensEncontrados(consultaDeItens, valores, refEdital) {
  if (!consultaDeItens) {
    return {
      cteConsulta: "",
      lateralItens: "",
      selecaoItens: "'[]'::jsonb",
    };
  }

  const parametroDosItens = `$${valores.push(consultaDeItens)}`;

  return {
    cteConsulta: `,
      consulta AS (
        SELECT websearch_to_tsquery(
          'portuguese',
          texto_para_busca(${parametroDosItens}::text)
        ) AS busca
      )`,
    lateralItens: lateralItensEncontrados(refEdital),
    selecaoItens: "coalesce(encontrados.itens, '[]'::jsonb)",
  };
}

// ---------------------------------------------------------------------
// 1. Busca pública

async function buscarOnde(
  { condicoes, valores, consultaDeItens, ramos },
  { pagina = 1, porPagina = 20 } = {},
) {
  const onde = condicoes.join("\n        AND ");

  const contagem = await database.query({
    text: `
      SELECT count(*)::int AS total
      FROM editais
      WHERE ${onde};
    `,
    values: valores,
  });

  const limite = `$${valores.length + 1}`;
  const deslocamento = `$${valores.length + 2}`;
  const valoresDaPagina = [...valores, porPagina, (pagina - 1) * porPagina];
  const { cteConsulta, lateralItens, selecaoItens } = blocoDeItensEncontrados(
    consultaDeItens,
    valoresDaPagina,
    "pagina",
  );

  const colunasDaPagina = [
    ...COLUNAS_DO_RESUMO,
    ...COLUNAS_DOS_LINKS,
    ...COLUNAS_DA_ELEGIBILIDADE,
    "detalhes_coletados_em",
  ]
    .map((coluna) => `editais.${coluna}`)
    .join(", ");

  const encontrados = await database.query({
    text: `
      WITH pagina AS (
        SELECT
          ${colunasDaPagina},
          conferencias.conferido_em,
          contagem_itens.itens_com_resultado,
          contagem_itens.total_itens,
          contagem_itens.itens_em_andamento,
          ${ORIGEM_PARA_A_ELEGIBILIDADE},
          ${ATO_DA_COMPRA}
        FROM editais
        LEFT JOIN conferencias ON conferencias.edital_id = editais.id
        ${lateralContagemDosItens("editais")}
        WHERE ${onde}
        ORDER BY editais.data_encerramento_proposta ASC NULLS LAST, editais.id
        LIMIT ${limite} OFFSET ${deslocamento}
      )${cteConsulta}
      SELECT
        pagina.*,
        principal.arquivo AS arquivo_principal,
        ${selecaoItens} AS itens_encontrados,
        coalesce(avisos.avisos, '[]'::jsonb) AS avisos
      FROM pagina
      ${lateralAvisos("pagina")}
      ${lateralArquivoPrincipal("pagina")}
      ${lateralItens}
      ORDER BY pagina.data_encerramento_proposta ASC NULLS LAST, pagina.id;
    `,
    values: valoresDaPagina,
  });

  const agora = new Date();

  return {
    total: contagem.rows[0].total,
    editais: encontrados.rows.map((linha) => {
      const avaliacao = avaliarLinha(linha, agora);

      return resumirEdital(linha, {
        arquivoPrincipal: linha.arquivo_principal,
        itensEncontrados: linha.itens_encontrados,
        ramos,
        dataEncerramentoProposta: avaliacao.dataEncerramentoProposta,
        elegibilidade: avaliacao.elegibilidade,
      });
    }),
  };
}

function buscar(filtros = {}, paginacao) {
  const { condicoes, valores } = montarCondicoes(filtros);

  return buscarOnde(
    {
      condicoes: [...condicoes, CONDICAO_SEM_IMPEDIMENTO],
      valores,
      consultaDeItens: consultaDosItens(filtros.palavra),
      ramos: filtros.ramo === undefined ? [] : [filtros.ramo],
    },
    paginacao,
  );
}

async function buscarParaEmpresa(
  empresa,
  { contatoId, filtros = {}, ...paginacao } = {},
) {
  const montada = condicoesParaEmpresa(empresa, { contatoId, filtros });

  if (montada === null) return { total: 0, editais: [] };

  return buscarOnde(
    {
      ...montada,
      condicoes: [...montada.condicoes, CONDICAO_SEM_IMPEDIMENTO],
    },
    paginacao,
  );
}

// ---------------------------------------------------------------------
// 2. Oportunidades (avaliação única e hidratação coesa da página)

async function temEditaisAbertosConferidos() {
  const { rows } = await database.query(`
    SELECT EXISTS (
      SELECT 1 FROM editais WHERE ${CONDICAO_DE_ABERTO}
    ) AS existe;
  `);

  return rows[0].existe;
}

// Busca os editais com Garantia que combinam com o perfil da empresa e
// avalia Elegibilidade, Confirmação na origem e prazo efetivo uma única vez.
async function candidatosParaEmpresa(
  empresa,
  {
    contatoId,
    filtros = {},
    comItens = false,
    limite = LIMITE_DE_CANDIDATOS,
    agora = new Date(),
  } = {},
) {
  const montada = condicoesParaEmpresa(empresa, { contatoId, filtros });

  if (montada === null) {
    return { candidatos: [], catalogoDisponivel: true };
  }

  const { condicoes, valores } = montada;
  const colunas = [
    ...COLUNAS_DO_RESUMO,
    ...COLUNAS_DOS_LINKS,
    "detalhes_coletados_em",
    "resumo",
    "situacao_compra_id",
    "data_abertura_proposta",
    "data_atualizacao",
    "data_atualizacao_global",
  ]
    .map((coluna) => `editais.${coluna}`)
    .join(", ");

  const resultado = await database.query({
    text: `
      SELECT
        ${colunas},
        conferencias.conferido_em,
        contagem_itens.itens_com_resultado,
        contagem_itens.total_itens,
        contagem_itens.itens_em_andamento,
        ${ORIGEM_PARA_A_ELEGIBILIDADE},
        ${ATO_DA_COMPRA},
        CASE WHEN editais.modalidade_id = ${PREGAO_ELETRONICO}
          THEN editais.informacao_complementar END AS informacao_complementar,
        coalesce(avisos.avisos, '[]'::jsonb) AS avisos,
        ${
          comItens
            ? `coalesce((
                SELECT jsonb_agg(
                  jsonb_build_object('numero_item', numero_item, 'descricao', descricao)
                  ORDER BY numero_item
                )
                FROM itens WHERE itens.edital_id = editais.id
              ), '[]'::jsonb)`
            : "'[]'::jsonb"
        } AS itens
      FROM editais
      LEFT JOIN conferencias ON conferencias.edital_id = editais.id
      ${lateralContagemDosItens("editais")}
      ${lateralAvisos("editais")}
      WHERE ${condicoes.join("\n        AND ")}
      ORDER BY editais.data_encerramento_proposta ASC NULLS LAST, editais.id
      LIMIT $${valores.length + 1};
    `,
    values: [...valores, limite],
  });

  if (resultado.rows.length === 0) {
    return {
      candidatos: [],
      catalogoDisponivel: await temEditaisAbertosConferidos(),
    };
  }

  const candidatos = resultado.rows.map((linha) => {
    const avaliacao = avaliarLinha(linha, agora);

    return {
      ...linha,
      data_encerramento_proposta: avaliacao.dataEncerramentoProposta,
      elegibilidade: avaliacao.elegibilidade,
      confirmacao_na_origem: avaliacao.confirmacaoNaOrigem,
    };
  });

  return { candidatos, catalogoDisponivel: true };
}

// Hidrata a página já ordenada e avaliada de Oportunidades em uma única
// consulta coesa (exigências lidas, arquivo principal e itens relevantes),
// sem repetir contagem nem reavaliar Elegibilidade.
async function hidratarPagina(
  daPagina,
  { palavrasChave = [], palavra, ramos = [] } = {},
) {
  if (daPagina.length === 0) return [];

  const ids = daPagina.map(({ id }) => id);
  const consultaDeItens =
    [...palavrasChave, palavra]
      .map(consultaDosItens)
      .filter(Boolean)
      .join(" or ") || null;
  const valores = [ids];
  const { cteConsulta, lateralItens, selecaoItens } = blocoDeItensEncontrados(
    consultaDeItens,
    valores,
    "pagina",
  );

  const resultado = await database.query({
    text: `
      WITH pagina AS (
        SELECT id, ordem
        FROM unnest($1::uuid[]) WITH ORDINALITY AS ids(id, ordem)
      )${cteConsulta}
      SELECT
        pagina.id,
        editais.exigencias,
        principal.arquivo AS arquivo_principal,
        ${selecaoItens} AS itens_encontrados
      FROM pagina
      JOIN editais ON editais.id = pagina.id
      ${lateralArquivoPrincipal("pagina")}
      ${lateralItens}
      ORDER BY pagina.ordem;
    `,
    values: valores,
  });

  const porId = new Map(resultado.rows.map((linha) => [linha.id, linha]));

  return daPagina.map((candidato) => {
    const extras = porId.get(candidato.id) ?? {};

    return {
      ...resumirEdital(candidato, {
        arquivoPrincipal: extras.arquivo_principal ?? null,
        itensEncontrados: extras.itens_encontrados ?? [],
        ramos,
        dataEncerramentoProposta: candidato.data_encerramento_proposta,
        elegibilidade: candidato.elegibilidade,
      }),
      resumo: candidato.resumo ?? null,
      nota: candidato.nota,
      detalhamento: candidato.detalhamento,
      motivos: candidato.motivos,
      confirmacao_na_origem: candidato.confirmacao_na_origem,
      exigencias: exigenciasParaLista(extras.exigencias) ?? null,
    };
  });
}

// ---------------------------------------------------------------------
// 3. Detalhe do edital (consulta coesa única, sem dependência circular)

async function buscarPorId(id) {
  if (typeof id !== "string" || !FORMATO_DE_UUID.test(id)) return null;

  const encontrados = await database.query({
    text: `
      SELECT
        editais.*,
        conferencias.conferido_em,
        itens_agregados.itens_com_resultado,
        itens_agregados.total_itens,
        itens_agregados.itens_em_andamento,
        itens_agregados.itens,
        ${ORIGEM_PARA_A_ELEGIBILIDADE},
        ${ATO_DA_COMPRA},
        coalesce(lista_arquivos.arquivos, '[]'::jsonb) AS arquivos
      FROM editais
      LEFT JOIN conferencias ON conferencias.edital_id = editais.id
      LEFT JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE (itens.dados_pncp->>'temResultado')::boolean)::int AS itens_com_resultado,
          count(*)::int AS total_itens,
          count(*) FILTER (WHERE coalesce(itens.dados_pncp->>'situacaoCompraItem', '1') = '1')::int AS itens_em_andamento,
          coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', itens.id,
                'numero_item', itens.numero_item,
                'descricao', itens.descricao,
                'quantidade', itens.quantidade,
                'valor_unitario_estimado', itens.valor_unitario_estimado,
                'valor_total', itens.valor_total,
                'unidade_medida', itens.unidade_medida,
                'material_ou_servico', itens.material_ou_servico,
                'orcamento_sigiloso', itens.orcamento_sigiloso,
                'tipo_beneficio', itens.tipo_beneficio,
                'tipo_beneficio_nome', itens.tipo_beneficio_nome,
                'catalogo_codigo_item', itens.catalogo_codigo_item,
                'ncm_nbs_codigo', itens.ncm_nbs_codigo
              )
              ORDER BY itens.numero_item
            ),
            '[]'::jsonb
          ) AS itens
        FROM itens
        WHERE itens.edital_id = editais.id
      ) AS itens_agregados ON true
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', arquivos.id,
            'sequencial_documento', arquivos.sequencial_documento,
            'titulo', arquivos.titulo,
            'tipo_documento_id', arquivos.tipo_documento_id,
            'tipo_documento_nome', arquivos.tipo_documento_nome,
            'url', arquivos.url,
            'data_publicacao_pncp', arquivos.data_publicacao_pncp
          )
          ORDER BY arquivos.sequencial_documento
        ) AS arquivos
        FROM arquivos
        WHERE arquivos.edital_id = editais.id
      ) AS lista_arquivos ON true
      WHERE editais.id = $1;
    `,
    values: [id],
  });

  if (encontrados.rowCount === 0) return null;

  const linha = encontrados.rows[0];
  const arquivos = (linha.arquivos ?? []).map((documento) => ({
    ...documento,
    data_publicacao_pncp: documento.data_publicacao_pncp
      ? new Date(documento.data_publicacao_pncp)
      : null,
  }));
  const avaliacao = avaliarLinha(
    {
      ...linha,
      avisos: linha.modalidade_id === PREGAO_ELETRONICO ? arquivos : [],
    },
    new Date(),
  );

  // dados_pncp, busca e colunas agregadas da avaliação são internas.
  const {
    dados_pncp,
    busca,
    ramos,
    conferido_em,
    itens_com_resultado,
    total_itens,
    itens_em_andamento,
    origem,
    ato_da_compra,
    itens: itensBrutos,
    arquivos: arquivosBrutos,
    ...dados
  } = linha;

  const completo = {
    ...comNumeros(dados, ["valor_total_estimado", "valor_total_homologado"]),
    ramos: ramosComNome(ramos),
    ...linksDoEdital(dados),
    itens: (itensBrutos ?? []).map((item) =>
      comNumeros(item, [
        "quantidade",
        "valor_unitario_estimado",
        "valor_total",
      ]),
    ),
    arquivos,
    arquivo_principal: arquivoPrincipal.escolher(arquivos),
    elegibilidade: avaliacao.elegibilidade,
    fase_na_origem: avaliacao.confirmacaoNaOrigem,
    garantia: avaliacao.garantia,
    data_encerramento_proposta: avaliacao.dataEncerramentoProposta,
  };

  return {
    ...completo,
    como_participar: participacao.comoParticipar(completo),
  };
}

// ---------------------------------------------------------------------
// 4. Exclusões, Cobertura de verificação e Confirmações na origem (monitoramento)

function consultaDosAbertosPeloPrazo() {
  const motivo = `CASE
    ${MOTIVOS_DE_EXCLUSAO.map(
      ([nome, condicao]) => `WHEN ${condicao} THEN '${nome}'`,
    ).join("\n    ")}
  END`;

  return `
    SELECT
      numero_controle_pncp,
      ${motivo} AS motivo,
      ${PLATAFORMA_DO_LINK} AS plataforma,
      EXISTS (
        SELECT 1 FROM conferencias_na_origem
        WHERE ${VALIDA_NA_ORIGEM}
      ) AS verificado_na_origem
    FROM editais
    WHERE ${PRAZO_ABERTO_EM_ALGUMA_FONTE}
  `;
}

async function motivosDeExclusao(numerosDeControle) {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, motivo, plataforma, verificado_na_origem
      FROM (${consultaDosAbertosPeloPrazo()}) AS abertos
      WHERE numero_controle_pncp = ANY($1);
    `,
    values: [numerosDeControle],
  });

  return Object.fromEntries(
    resultado.rows.map((linha) => [
      linha.numero_controle_pncp,
      {
        motivo: linha.motivo,
        plataforma: linha.plataforma,
        verificadoNaOrigem: linha.verificado_na_origem,
      },
    ]),
  );
}

async function exclusoesECobertura() {
  const resultado = await database.query(`
    WITH abertos AS (${consultaDosAbertosPeloPrazo()})
    SELECT
      plataforma,
      coalesce(motivo, 'no_feed') AS motivo,
      count(*)::int AS total,
      count(*) FILTER (WHERE verificado_na_origem)::int AS verificados
    FROM abertos
    GROUP BY 1, 2;
  `);

  const porMotivo = Object.fromEntries(
    [...MOTIVOS_DE_EXCLUSAO.map(([nome]) => nome), "no_feed"].map((nome) => [
      nome,
      0,
    ]),
  );
  const porPlataforma = new Map();
  let abertosPeloPrazo = 0;

  for (const linha of resultado.rows) {
    porMotivo[linha.motivo] += linha.total;
    abertosPeloPrazo += linha.total;

    const plataforma = porPlataforma.get(linha.plataforma) ?? {
      plataforma: linha.plataforma,
      abertos: 0,
      noFeed: 0,
      verificadosNaOrigem: 0,
      noFeedVerificadosNaOrigem: 0,
    };

    plataforma.abertos += linha.total;
    plataforma.verificadosNaOrigem += linha.verificados;

    if (linha.motivo === "no_feed") {
      plataforma.noFeed += linha.total;
      plataforma.noFeedVerificadosNaOrigem += linha.verificados;
    }

    porPlataforma.set(linha.plataforma, plataforma);
  }

  const cobertura = [...porPlataforma.values()]
    .map((plataforma) => {
      const integrada = plataformas.ehIntegrada(plataforma.plataforma);

      return {
        ...plataforma,
        nome: plataformas.nome(plataforma.plataforma),
        integrada,
        cobertura:
          plataforma.abertos > 0
            ? plataforma.verificadosNaOrigem / plataforma.abertos
            : null,
        lacuna: plataformas.motivoSemIntegracao(plataforma.plataforma),
      };
    })
    .sort((a, b) => b.abertos - a.abertos);

  return {
    exclusoes: {
      abertosPeloPrazo,
      noFeed: porMotivo.no_feed,
      porMotivo,
    },
    cobertura,
  };
}

async function confirmacoesNaOrigem() {
  const resultado = await database.query(`
    WITH conferencias AS (
      SELECT
        conferencias_na_origem.*,
        editais.data_encerramento_proposta,
        editais.situacao_compra_id,
        (${CONFIRMACAO_NA_ORIGEM_VALIDA}) AS valida
      FROM conferencias_na_origem
      JOIN editais ON editais.id = conferencias_na_origem.edital_id
    ),
    motivos AS (
      SELECT plataforma, jsonb_object_agg(tentativa_resultado, total) AS motivos
      FROM (
        SELECT plataforma, tentativa_resultado, count(*)::int AS total
        FROM conferencias
        WHERE conferido_em >= now() - interval '24 hours'
          AND tentativa_resultado IS NOT NULL
          AND tentativa_resultado <> 'confirmado'
        GROUP BY 1, 2
      ) contagem
      GROUP BY 1
    )
    SELECT
      conferencias.plataforma,
      count(*) FILTER (WHERE valida AND estado = 'aceitando')::int AS aceitando,
      count(*) FILTER (WHERE valida AND estado = 'nao_aceitando')::int AS nao_aceitando,
      count(*) FILTER (WHERE NOT valida)::int AS nao_confirmado,
      count(*) FILTER (
        WHERE valida AND estado = 'nao_aceitando'
          AND data_encerramento_proposta >= now()
          AND ${SITUACAO_QUE_ACEITA}
      )::int AS divergencias,
      coalesce(motivos.motivos, '{}'::jsonb) AS motivos_24h
    FROM conferencias
    LEFT JOIN motivos ON motivos.plataforma = conferencias.plataforma
    GROUP BY conferencias.plataforma, motivos.motivos
    ORDER BY conferencias.plataforma;
  `);

  return resultado.rows.map((linha) => ({
    plataforma: linha.plataforma,
    aceitando: linha.aceitando,
    naoAceitando: linha.nao_aceitando,
    naoConfirmado: linha.nao_confirmado,
    divergencias: linha.divergencias,
    motivos24h: linha.motivos_24h,
  }));
}

// ---------------------------------------------------------------------
// 5. Fila priorizada de hidratação de detalhes (Onda 2 da coleta horária)

// Editais pendentes de detalhes que não estão condenados pelo cabeçalho nem
// por ato da compra ativo, priorizando primeiro os ramos de empresas
// acompanhadas por usuários (ou contatos ativos) ou pesquisadas recentemente
// e, em seguida, o encerramento mais próximo (ASC NULLS LAST).
// Informa `buscarArquivos`: true para a fila prioritária e para pregões no
// escopo do Compras.gov.br (onde anexos alteram a Elegibilidade); false nos
// demais casos, permitindo adiar a busca inicial de arquivos até o acesso.
async function filaDeDetalhes({ limite = 25 } = {}) {
  const resultado = await database.query({
    text: `
      WITH ramos_prioritarios AS (
        SELECT coalesce(array_agg(DISTINCT ramo), '{}'::text[]) AS ramos_ativos
        FROM empresas,
             LATERAL unnest(empresas.ramos) AS ramo
        WHERE ramo <> 'nao_classificado'
          AND (
            EXISTS (
              SELECT 1 FROM usuarios WHERE usuarios.empresa_id = empresas.id
            )
            OR EXISTS (
              SELECT 1 FROM contatos
              WHERE contatos.empresa_id = empresas.id
                AND contatos.status = 'ativo'
            )
            OR GREATEST(empresas.dados_publicos_em, empresas.atualizado_em)
              >= now() - interval '${DIAS_EMPRESA_RECENTE} days'
          )
      )
      SELECT
        editais.numero_controle_pncp,
        editais.orgao_cnpj,
        editais.ano_compra,
        editais.sequencial_compra,
        (
          coalesce(editais.ramos, '{}'::text[]) && ramos_prioritarios.ramos_ativos
        ) AS prioritario,
        coalesce(
          (
            coalesce(editais.ramos, '{}'::text[]) && ramos_prioritarios.ramos_ativos
          ) OR (${NO_ESCOPO_DO_COMPRAS_GOV}),
          false
        ) AS buscar_arquivos
      FROM editais
      CROSS JOIN ramos_prioritarios
      WHERE ${PENDENTE_NA_FILA_DE_DETALHES}
      ORDER BY
        prioritario DESC,
        editais.data_encerramento_proposta ASC NULLS LAST,
        (editais.modalidade_id = ANY($2::int[])) DESC NULLS LAST,
        editais.id
      LIMIT $1;
    `,
    values: [limite, MODALIDADES_COM_DISPUTA],
  });

  return resultado.rows.map((linha) => ({
    numeroControlePNCP: linha.numero_controle_pncp,
    contratacao: {
      cnpj: linha.orgao_cnpj,
      ano: linha.ano_compra,
      sequencial: linha.sequencial_compra,
    },
    prioritario: Boolean(linha.prioritario),
    buscarArquivos: Boolean(linha.buscar_arquivos),
  }));
}

async function contarFilaDeDetalhes() {
  const resultado = await database.query(`
    SELECT count(*)::int AS total
    FROM editais
    WHERE ${PENDENTE_NA_FILA_DE_DETALHES};
  `);

  return resultado.rows[0].total;
}

exports.ErroDeValidacao = ErroDeValidacao;
exports.HORAS_DE_GARANTIA = HORAS_DE_GARANTIA;
exports.MODALIDADES_COM_DISPUTA = MODALIDADES_COM_DISPUTA;
exports.TEXTOS = TEXTOS;
exports.validar = validar;
exports.consultaDosItens = consultaDosItens;
exports.ramosComNome = ramosComNome;
exports.validoAte = validoAte;
exports.estadoNaOrigem = estadoNaOrigem;
exports.avaliarElegibilidade = avaliarElegibilidade;
exports.buscar = buscar;
exports.buscarParaEmpresa = buscarParaEmpresa;
exports.candidatosParaEmpresa = candidatosParaEmpresa;
exports.hidratarPagina = hidratarPagina;
exports.buscarPorId = buscarPorId;
exports.consultaDosAbertosPeloPrazo = consultaDosAbertosPeloPrazo;
exports.motivosDeExclusao = motivosDeExclusao;
exports.exclusoesECobertura = exclusoesECobertura;
exports.confirmacoesNaOrigem = confirmacoesNaOrigem;
exports.filaDeDetalhes = filaDeDetalhes;
exports.contarFilaDeDetalhes = contarFilaDeDetalhes;
