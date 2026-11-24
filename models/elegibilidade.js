// A empresa ainda pode entrar nesta licitação? A nota de encaixe diz se vale
// a pena olhar o edital; a elegibilidade diz se o prazo aberto é para uma
// proposta inicial que qualquer empresa pode mandar agora. Só o que fica
// "aberto" (ou sem decisão, null) é recomendado em Novas oportunidades.
//
// Em qualquer portal, com os dados do PNCP: licitação revogada, anulada ou
// suspensa; prazo vencido; itens que já têm resultado (a disputa já
// aconteceu, mesmo que o prazo diga outra coisa; no credenciamento, não:
// cada credenciado vira um resultado); nenhum item em andamento; e prazo
// de proposta de 9 meses ou mais nas modalidades com disputa, sempre a
// data digitada errada.
//
// Só no pregão eletrônico do Compras.gov.br, o texto do edital e os avisos
// publicados no PNCP também contam (convocados, pré-análise,
// pré-qualificação, reabertura...). Fora dele, o edital que passa nas
// conferências de qualquer portal fica sem decisão (null) e segue como
// antes.
//
// O Shoyu garante a fase: nunca manda a pessoa conferir no portal. O que
// ele não consegue garantir que está aberto fica "nao_confirmado" e sai
// do feed e das novas oportunidades (models/filtro.js faz o mesmo em SQL).
//
// Cada decisão traz o motivo, a fonte e, quando há, o trecho ou o aviso que
// a sustenta. Função pura: roda também no navegador.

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
const DOMINIOS_DO_COMPRAS_GOV = [
  "comprasnet.gov.br",
  "compras.gov.br",
  "estaleiro.serpro.gov.br",
];

// situacaoCompraId do PNCP.
const REVOGADA = 2;
const ANULADA = 3;
const SUSPENSA = 4;

// Nas modalidades com disputa (modalidadeId do PNCP: leilão, concurso,
// concorrência, pregão e dispensa), um prazo de proposta tão longo é a data
// digitada errada. Na amostra de 19/11/2026, os errados tinham de 1 a 3
// anos; os abertos de verdade (reabertos depois de suspensão), até 8 meses.
// Credenciamento, pré-qualificação, manifestação de interesse e
// inexigibilidade ficam abertos por anos de verdade.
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

function data(momento) {
  return DATA.format(new Date(momento));
}

function dataHora(momento) {
  return `${data(momento)} às ${HORA.format(new Date(momento))}`;
}

function semAcentos(texto) {
  return String(texto)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[-_]+/g, " ");
}

function hostDoLink(link) {
  try {
    return new URL(link).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function noEscopo(edital) {
  if (edital.modalidade_id !== PREGAO_ELETRONICO) return false;

  const host = hostDoLink(edital.link_sistema_origem);

  return (
    host !== null &&
    DOMINIOS_DO_COMPRAS_GOV.some(
      (dominio) => host === dominio || host.endsWith(`.${dominio}`),
    )
  );
}

function fonteDoPncp(edital) {
  return {
    nome: "PNCP",
    link: `https://pncp.gov.br/app/editais/${edital.orgao_cnpj}/${edital.ano_compra}/${edital.sequencial_compra}`,
  };
}

function fonteDoAviso(aviso) {
  return {
    nome: `Aviso publicado no PNCP em ${data(aviso.data_publicacao_pncp)}`,
    link: aviso.url,
  };
}

// A primeira frase do edital (objeto e informação complementar) que bate
// com o padrão, como foi escrita.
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

// Os avisos reconhecidos, do mais novo para o mais antigo.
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

function mesesDepois(momento, meses) {
  const depois = new Date(momento);

  depois.setUTCMonth(depois.getUTCMonth() + meses);

  return depois;
}

// O que impede uma proposta nova em qualquer portal. Cada parte devolve a
// decisão, ou null se nada impede.
//
// "2026-06-08" (dia, sem hora) -> "08/06/2026".
function dataDoDia(dia) {
  const [ano, mes, numero] = String(dia).slice(0, 10).split("-");

  return `${numero}/${mes}/${ano}`;
}

// A página pública do contrato ou da ata no PNCP, pelo número de controle:
// "05054937000163-2-000020/2026" e "45786159000111-1-000008/2024-000001".
function linkDoAto({ tipo, numero_controle_pncp: numero }) {
  const partes = /^(\d{14})-\d-(\d+)\/(\d{4})(?:-(\d+))?$/.exec(numero ?? "");

  if (!partes) return "https://pncp.gov.br/app";

  const [, cnpj, sequencial, ano, sequencialDaAta] = partes;

  return tipo === "ata"
    ? `https://pncp.gov.br/app/atas/${cnpj}/${ano}/${Number(sequencial)}/${Number(sequencialDaAta)}`
    : `https://pncp.gov.br/app/contratos/${cnpj}/${ano}/${Number(sequencial)}`;
}

// Contrato ou ata de registro de preço que o PNCP liga à compra
// (edital.ato_da_compra, da tabela atos_da_compra): nas modalidades com
// disputa, ela já aconteceu. No credenciamento e nas outras sem disputa,
// contrato é o normal com o edital aberto.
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
      nome: ato.tipo === "ata" ? "Ata no PNCP" : "Contrato no PNCP",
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

  // No credenciamento, cada credenciado vira um resultado no PNCP: o
  // edital segue aberto.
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

// Os prazos do PNCP: a origem, quando lida, vale mais que eles.
function prazosDoPncp(edital, agora) {
  const comDisputa = MODALIDADES_COM_DISPUTA.includes(edital.modalidade_id);
  const encerramento = edital.data_encerramento_proposta
    ? new Date(edital.data_encerramento_proposta)
    : null;

  if (encerramento && encerramento < agora) {
    return decisao("prazo_encerrado", edital, {
      motivo: `O recebimento de propostas terminou em ${dataHora(encerramento)} (horário de Brasília).`,
    });
  }

  // Se o recebimento ainda não começou, nem o credenciamento sem prazo final
  // recebe proposta agora (models/filtro.js faz o mesmo).
  if (edital.data_abertura_proposta) {
    const abertura = new Date(edital.data_abertura_proposta);

    if (abertura > agora) {
      return decisao("prazo_encerrado", edital, {
        motivo: `O recebimento de propostas começa em ${dataHora(abertura)} (horário de Brasília).`,
      });
    }
  }

  // Sem prazo, o credenciamento (e as outras sem disputa) fica aberto por
  // tempo indeterminado.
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
      motivo: `O PNCP diz que as propostas são recebidas de ${data(edital.data_abertura_proposta)} a ${data(encerramento)}. Nenhuma licitação desta modalidade fica ${MESES_DE_PRAZO_IMPOSSIVEL} meses ou mais recebendo propostas: a data está errada no PNCP.`,
    });
  }

  return null;
}

function conferido(origem) {
  return `Confirmado em ${dataHora(origem.confirmadoEm)}.`;
}

// O estado na plataforma de origem em uma frase, para a tela
// (models/confirmacao-na-origem.js calcula o estado). Nunca diz
// "confirmado" sem confirmação que ainda vale. null sem estado.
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
  const quando = dataHora(origem.confirmadoEm);

  if (origem.estado === "aceitando") {
    return `Confirmado no ${origem.fonte.nome} em ${quando}: ${fase}, recebendo propostas.`;
  }

  return `Confirmado no ${origem.fonte.nome} em ${quando}: ${fase}, não aceita proposta nova.`;
}

// O resumo da origem que vai junto de toda decisão.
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

// A confirmação que ainda vale na plataforma de origem
// (models/confirmacao-na-origem.js). "nao_aceitando" tira o edital mesmo
// com o prazo do PNCP no futuro. null se não há confirmação que valha:
// "nao_confirmado" nunca decide nada, as regras do PNCP seguem.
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
      `${fase}: não recebe propostas até ser reaberta. ${conferido(origem)}`,
    );
  }

  if (
    origem.estado === "nao_aceitando" &&
    origem.motivo === "prazo_da_plataforma_passou" &&
    encerramento
  ) {
    return comDecisao(
      "prazo_encerrado",
      `${fase}, mas o recebimento de propostas terminou em ${dataHora(encerramento)} (horário de Brasília). ${conferido(origem)}`,
    );
  }

  if (origem.estado === "nao_aceitando") {
    return comDecisao(
      "prazo_encerrado",
      `${fase}: não recebe mais propostas. ${conferido(origem)}`,
    );
  }

  if (!encerramento) {
    return comDecisao("aberto", `${fase}. ${conferido(origem)}`);
  }

  if (encerramento < agora) {
    return comDecisao(
      "prazo_encerrado",
      `${fase}, mas o recebimento de propostas terminou em ${dataHora(encerramento)} (horário de Brasília). ${conferido(origem)}`,
    );
  }

  const partes = [
    `${fase}, com propostas até ${dataHora(encerramento)} (horário de Brasília).`,
  ];
  const doPncp = edital.data_encerramento_proposta
    ? new Date(edital.data_encerramento_proposta)
    : null;

  // Um minuto de folga: o PNCP às vezes guarda 11:59:59.
  if (doPncp && Math.abs(doPncp - encerramento) >= 60 * 1000) {
    partes.push(`O PNCP diz ${dataHora(doPncp)}; vale o prazo da plataforma.`);
  }

  partes.push(conferido(origem));

  return comDecisao("aberto", partes.join(" "));
}

// edital: a linha da tabela editais, com itens_com_resultado (quantos itens
// já têm resultado no PNCP), total_itens e itens_em_andamento (quantos o
// PNCP diz "em andamento"; sem eles, os itens não entram na decisão). avisos: os arquivos do edital no PNCP
// ({ titulo, url, data_publicacao_pncp }). preQualificacaoConfirmada: a
// empresa confirmou que atende à pré-qualificação que o edital exige.
// origem: o estado na plataforma de origem, de
// models/confirmacao-na-origem.js ({ estado, fase, texto, encerramento,
// fonte, confirmadoEm, motivo, explicacao, plataforma }), ou null.
// Devolve { status, texto, motivo, fonte: { nome, link }, trecho, portal,
// origem }, ou null se nada impede e o edital está fora do Compras.gov.br.
// origem (só quando o estado na origem foi passado): { estado, descricao,
// fonte, confirmadoEm, motivo }.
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
      motivo: `Há um aviso de ${revogacao.nome} publicado no PNCP em ${data(revogacao.data_publicacao_pncp)}: a licitação não recebe mais propostas, ainda que a situação no PNCP não tenha sido atualizada.`,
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
      motivo: `Há um aviso de ${novoAviso.nome} publicado no PNCP em ${data(novoAviso.data_publicacao_pncp)}, depois da última atualização do prazo: a licitação não recebe propostas até ser reaberta.`,
      fonte: fonteDoAviso(novoAviso),
      trecho: novoAviso.titulo,
    });
  }

  if (novoAviso) {
    return decisao("nao_confirmado", edital, {
      motivo: `Há um aviso de ${novoAviso.nome} publicado no PNCP em ${data(novoAviso.data_publicacao_pncp)}, depois da última atualização do prazo: o prazo do PNCP pode não valer mais.`,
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

  // Aberto. Se houve aviso antes, o prazo do PNCP já é o atualizado.
  const anterior = reconhecidos.find((aviso) => aviso.tipo !== "revogacao");
  const partes = [
    `O PNCP informa que o recebimento de propostas vai até ${dataHora(encerramento)} (horário de Brasília).`,
  ];

  if (anterior) {
    partes.push(
      `O prazo foi atualizado no PNCP depois do aviso de ${anterior.nome} de ${data(anterior.data_publicacao_pncp)}.`,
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

  // Toda decisão diz o que se sabe da plataforma de origem, confirmado ou
  // não.
  return { ...decisaoTomada, origem: resumoDaOrigem(opcoes.origem) };
}

exports.TEXTOS = TEXTOS;
// Para models/filtro.js repetir as mesmas regras em SQL.
exports.CREDENCIAMENTO = CREDENCIAMENTO;
exports.PREGAO_ELETRONICO = PREGAO_ELETRONICO;
exports.DOMINIOS_DO_COMPRAS_GOV = DOMINIOS_DO_COMPRAS_GOV;
exports.MODALIDADES_COM_DISPUTA = MODALIDADES_COM_DISPUTA;
exports.MESES_DE_PRAZO_IMPOSSIVEL = MESES_DE_PRAZO_IMPOSSIVEL;
exports.SITUACOES_SEM_PROPOSTA = [REVOGADA, ANULADA, SUSPENSA];
exports.TIPOS_DE_AVISO = TIPOS_DE_AVISO;
exports.PRE_ANALISE = PRE_ANALISE;
exports.noEscopo = noEscopo;
exports.avaliarElegibilidade = avaliarElegibilidade;
exports.descreverOrigem = descreverOrigem;
exports.resumoDaOrigem = resumoDaOrigem;
