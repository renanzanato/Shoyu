// Ferramenta de medição (não é código da aplicação): o registro de cada
// edital da amostra do feed comparada com o PNCP e com a plataforma de
// origem (README.md). Funções puras; quem consulta o PNCP e a origem é
// comparar-amostra.mjs.
//
// Cada edital registra: número de controle PNCP, URLs públicas (PNCP e
// origem, ou o motivo de não haver a da origem), modalidade, datas e
// horários (no feed e no PNCP; o encerramento da origem quando ela mostra),
// a fase observada em cada fonte e o horário de cada verificação.

// "nao_confirmada": a fonte foi lida, mas não diz a fase com segurança
// (prazo implausível no PNCP, página da origem sem campo de status).
// "desconhecida": a fonte não foi lida.
const FASES = [
  "aberta",
  "suspensa",
  "encerrada",
  "nao_confirmada",
  "desconhecida",
];
const FASES_CONFIRMADAS = ["aberta", "suspensa", "encerrada"];

// As mesmas referências de domínio da Elegibilidade: nas modalidades com
// disputa (modalidadeId do PNCP), prazo de proposta de 9 meses ou mais é data
// errada; no credenciamento (12), item com resultado é normal com edital aberto.
const { MODALIDADES_COM_DISPUTA } = require("../../models/elegibilidade.js");
const CREDENCIAMENTO = 12;
const MESES_DE_PRAZO_IMPOSSIVEL = 9;
const RESULTADOS_DA_ORIGEM = [
  "lida",
  "sem_link",
  "pagina_inicial",
  "bloqueada_captcha",
  "bloqueada_cloudflare",
  "erro",
];
const NUMERO_DE_CONTROLE = /^\d{14}-\d-\d{6}\/\d{4}$/;
const URL_DO_PNCP =
  /^https:\/\/pncp\.gov\.br\/app\/editais\/\d{14}\/\d{4}\/\d+$/;
const DOMINIOS_COM_CAPTCHA = [
  "estaleiro.serpro.gov.br",
  "compras.gov.br",
  "comprasnet.gov.br",
];

function semAcentos(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function momentoValido(valor) {
  return (
    typeof valor === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(valor) &&
    !Number.isNaN(new Date(valor).getTime())
  );
}

function preenchido(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

// Os campos exigidos que faltam no registro, na ordem em que aparecem.
// Datas: a chave tem de existir; null vale quando a fonte não traz a data.
function camposFaltando(r) {
  const faltando = [];
  const exigir = (campo, ok) => {
    if (!ok) faltando.push(campo);
  };
  const urls = r.urls ?? {};
  const feed = r.feed ?? {};
  const pncp = r.pncp ?? {};
  const origem = r.origem ?? {};

  exigir(
    "numero_controle_pncp",
    NUMERO_DE_CONTROLE.test(r.numero_controle_pncp ?? ""),
  );
  exigir("urls.pncp", URL_DO_PNCP.test(urls.pncp ?? ""));
  if (!/^https?:\/\//.test(urls.origem ?? "")) {
    exigir("urls.motivo_sem_origem", preenchido(urls.motivo_sem_origem));
  }
  exigir("modalidade", preenchido(r.modalidade));

  for (const campo of ["abertura", "encerramento"]) {
    exigir(`feed.${campo}`, campo in feed);
  }

  exigir("pncp.verificado_em", momentoValido(pncp.verificado_em));
  for (const campo of ["publicacao", "abertura", "encerramento"]) {
    exigir(`pncp.${campo}`, campo in pncp);
  }
  exigir("pncp.fase", FASES.includes(pncp.fase));

  if (/^https?:\/\//.test(urls.origem ?? "")) {
    exigir("origem.verificado_em", momentoValido(origem.verificado_em));
  }
  exigir("origem.resultado", RESULTADOS_DA_ORIGEM.includes(origem.resultado));
  exigir("origem.fase", FASES.includes(origem.fase));

  exigir("fase_observada.fase", FASES.includes(r.fase_observada?.fase));

  return faltando;
}

// "2026-11-25T08:59:00" (Brasília, como o PNCP publica) em ISO UTC.
function deBrasilia(data) {
  if (!data) return null;
  return new Date(
    /[zZ]|[+-]\d{2}:\d{2}$/.test(data) ? data : `${data}-03:00`,
  ).toISOString();
}

// Os itens do PNCP resumidos. com_resultado conta temResultado: o nome da
// situação do item ("Em andamento") não muda quando a disputa acaba.
function resumoDosItens(lista) {
  const situacao = {};

  for (const item of lista) {
    const nome = item.situacaoCompraItemNome ?? String(item.situacaoCompraItem);
    situacao[nome] = (situacao[nome] ?? 0) + 1;
  }

  return {
    total: lista.length,
    situacao,
    com_resultado: lista.filter((item) => item.temResultado).length,
    em_andamento: lista.filter((item) => item.situacaoCompraItem === 1).length,
  };
}

// O registro do PNCP (sem a fase) a partir do JSON cru que o PNCP devolve:
// { baixado_em, compra, itens, arquivos }, cada um com { status, corpo }
// (baixar-do-pncp.mjs, comparar-amostra.mjs).
function pncpDoJsonCru({ baixado_em: baixadoEm, compra, itens, arquivos }) {
  const corpo = compra?.corpo ?? {};
  const listaDeItens = Array.isArray(itens?.corpo) ? itens.corpo : [];
  const listaDeArquivos = Array.isArray(arquivos?.corpo) ? arquivos.corpo : [];

  return {
    verificado_em: baixadoEm,
    status_http: compra?.status ?? null,
    situacao: corpo.situacaoCompraNome ?? null,
    modalidade_id: corpo.modalidadeId ?? null,
    publicacao: deBrasilia(corpo.dataPublicacaoPncp),
    abertura: deBrasilia(corpo.dataAberturaProposta),
    encerramento: deBrasilia(corpo.dataEncerramentoProposta),
    atualizacao: deBrasilia(
      corpo.dataAtualizacaoGlobal ?? corpo.dataAtualizacao,
    ),
    valor_homologado: corpo.valorTotalHomologado ?? null,
    itens: resumoDosItens(listaDeItens),
    avisos: listaDeArquivos.map((a) => ({
      titulo: a.titulo,
      tipo: a.tipoDocumentoNome,
      data_publicacao_pncp: deBrasilia(a.dataPublicacaoPncp),
    })),
  };
}

function mesesDepois(momento, meses) {
  const depois = new Date(momento);

  depois.setUTCMonth(depois.getUTCMonth() + meses);

  return depois;
}

// A fase pelo que o PNCP publica: situação da compra, itens e prazo, com
// as regras de models/elegibilidade.js. { fase, motivo }.
function faseNoPncp(pncp, verificadoEm) {
  const situacao = semAcentos(pncp?.situacao);

  if (!situacao) {
    return { fase: "desconhecida", motivo: "O PNCP não respondeu" };
  }
  if (/revogad|anulad/.test(situacao)) {
    return { fase: "encerrada", motivo: pncp.situacao };
  }
  if (/suspens/.test(situacao)) {
    return { fase: "suspensa", motivo: pncp.situacao };
  }

  const itens = pncp.itens ?? {};
  const credenciamento = pncp.modalidade_id === CREDENCIAMENTO;

  // Valor homologado e temResultado dizem que a disputa acabou, ainda que
  // o item continue "Em andamento" no PNCP. No credenciamento, cada
  // credenciado vira um resultado: o edital segue aberto.
  if (!credenciamento && Number(pncp.valor_homologado) > 0) {
    return {
      fase: "encerrada",
      motivo: "Valor homologado publicado: disputa concluída",
    };
  }
  if (!credenciamento && Number(itens.com_resultado) > 0) {
    return {
      fase: "encerrada",
      motivo: `${itens.com_resultado} de ${itens.total} itens com resultado: disputa concluída`,
    };
  }

  const situacoesDosItens = Object.entries(itens.situacao ?? {});

  if (
    Number(itens.total) > 0 &&
    situacoesDosItens.every(([nome]) =>
      /cancelad|desert|fracassad|anulad|revogad/.test(semAcentos(nome)),
    )
  ) {
    return {
      fase: "encerrada",
      motivo: `Todos os ${itens.total} itens cancelados, desertos ou fracassados`,
    };
  }

  if (
    pncp.encerramento &&
    new Date(pncp.encerramento) < new Date(verificadoEm)
  ) {
    return { fase: "encerrada", motivo: "Prazo de proposta vencido" };
  }

  if (
    MODALIDADES_COM_DISPUTA.includes(pncp.modalidade_id) &&
    pncp.abertura &&
    pncp.encerramento &&
    new Date(pncp.encerramento) >=
      mesesDepois(pncp.abertura, MESES_DE_PRAZO_IMPOSSIVEL)
  ) {
    return {
      fase: "nao_confirmada",
      motivo: "prazo implausível, fase não confirmada pelo PNCP",
    };
  }

  return {
    fase: "aberta",
    motivo: `${pncp.situacao}, sem valor homologado, sem item com resultado e com prazo no futuro`,
  };
}

function hostDe(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

// O que deu a tentativa de ler a página da origem: { url, url_final,
// status, titulo, texto }.
function resultadoDaOrigem({ url, url_final, status, titulo, texto }) {
  const conteudo = semAcentos(`${titulo ?? ""} ${texto ?? ""}`);

  if (
    /cloudflare|verificacao de seguranca|just a moment|um momento/.test(
      conteudo,
    )
  ) {
    return "bloqueada_cloudflare";
  }
  if (/hcaptcha|captcha/.test(conteudo)) return "bloqueada_captcha";

  const endereco = hostDe(url_final || url);
  const host = endereco?.hostname.toLowerCase() ?? "";

  if (
    DOMINIOS_COM_CAPTCHA.some((d) => host === d || host.endsWith(`.${d}`)) &&
    semAcentos(texto).length < 200
  ) {
    // O Compras.gov.br só mostra a compra depois do hCaptcha.
    return "bloqueada_captcha";
  }

  if (typeof status !== "number" || status >= 400) return "erro";

  const original = hostDe(url);

  if (
    original &&
    original.pathname.replace(/\/+$/, "") === "" &&
    !original.search
  ) {
    return "pagina_inicial";
  }

  return "lida";
}

// A fase pelo texto visível de uma página que o Shoyu ainda não lê
// (models/fase-na-origem.js), aberta no navegador. Só vale o que vem num
// campo de status da página: palavras soltas no meio do texto (nome de
// arquivo, ofício antigo, "Critério de julgamento", o "Concluído" do
// download) não decidem a fase. { fase, trecho, motivo }.

// O valor do campo de status, sem acentos.
const VALORES_DE_FASE = [
  ["suspensa", /suspens/],
  [
    "aberta",
    /acolhimento de propostas|recebendo propostas|recebimento de propostas|recepcao de propostas|inscricao de propostas|propostas abertas|^publicad[oa]$|^aberto$|^aberta$/,
  ],
  [
    "encerrada",
    /homologad|adjudicad|revogad|anulad|fracassad|desert|cancelad|finalizad|encerrad|conclui|disputa|habilitacao|julgamento|recurso|aceitacao|negociacao|sessao/,
  ],
];

function faseDoValor(valor) {
  const normalizado = semAcentos(valor);

  return (
    VALORES_DE_FASE.find(([, padrao]) => padrao.test(normalizado))?.[0] ?? null
  );
}

// "Situação: X", "Status:\nX", "Situação\tX", "Fase atual: X".
const CAMPO_DE_STATUS =
  /^[ \t]*(situacao|status|fase|etapa)( atual| do processo| da licitacao| do edital)?[ \t]*:?[ \t]*(?:\t|:|\n)[ \t]*([^\t\n]+)/m;
// Licitações-e: o status vem logo abaixo do número do processo.
const CABECALHO_DO_LICITACOES_E =
  /^[ \t]*●[ \t]*(\d+)[ \t]*\n[ \t]*-[ \t]*([^\n]+)/m;
// Tabela de lotes (Pregão Online Banrisul): começa na linha "LOTES"; cada
// lote começa por "número<tab>" e pode quebrar em várias linhas; a situação
// é a última coluna.
function lotesDaTabela(texto) {
  const linhas = texto.split("\n");
  const inicio = linhas.findIndex((linha) => /^\s*lotes\s*$/i.test(linha));

  if (inicio < 0) return [];

  const lotes = [];

  for (const linha of linhas.slice(inicio + 1)) {
    if (/^\s*\*/.test(linha)) break;

    if (/^\d+\t/.test(linha)) {
      lotes.push(linha);
    } else if (lotes.length > 0) {
      lotes[lotes.length - 1] += `\t${linha}`;
    }
  }

  return lotes.map((lote) => {
    const colunas = lote.split("\t").map((coluna) => coluna.trim());

    return { lote: colunas[0], valor: colunas[colunas.length - 1] };
  });
}

function semAcentosNaLinha(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[ \u00a0]+/g, " ")
    .replace(/\r/g, "");
}

function faseDosLotes(texto) {
  const lotes = lotesDaTabela(texto)
    .map((lote) => ({ ...lote, fase: faseDoValor(lote.valor) }))
    .filter((lote) => lote.fase);

  if (lotes.length === 0) return null;

  const aberto = lotes.find((lote) => lote.fase === "aberta");

  if (aberto) {
    return { fase: "aberta", trecho: `Lote ${aberto.lote}: ${aberto.valor}` };
  }

  const suspenso = lotes.find((lote) => lote.fase === "suspensa");

  if (suspenso) {
    return {
      fase: "suspensa",
      trecho: `Lote ${suspenso.lote}: ${suspenso.valor}`,
    };
  }

  return {
    fase: "encerrada",
    trecho: lotes.map((lote) => `Lote ${lote.lote}: ${lote.valor}`).join("; "),
  };
}

function faseNoTexto(texto) {
  const original = String(texto ?? "").replace(/\r/g, "");
  const normalizado = semAcentosNaLinha(original);

  const licitacoesE = CABECALHO_DO_LICITACOES_E.exec(normalizado);

  if (licitacoesE) {
    const valor = valorOriginal(original, licitacoesE);
    const trecho = `${licitacoesE[1]} - ${valor}`;
    const fase = faseDoValor(valor);

    return fase
      ? { fase, trecho, motivo: null }
      : {
          fase: "nao_confirmada",
          trecho,
          motivo: `O campo de status não diz a fase: “${valor}”`,
        };
  }

  const campo = CAMPO_DE_STATUS.exec(normalizado);

  if (!campo) {
    return {
      fase: "nao_confirmada",
      trecho: null,
      motivo: "A página não tem um campo de status",
    };
  }

  const valor = campo[3].trim();
  const trecho = trechoOriginal(original, campo);
  const valorComAcentos = trecho.slice(trecho.indexOf(":") + 1).trim();

  if (/depende dos lotes/.test(valor)) {
    const lotes = faseDosLotes(original);

    if (lotes) return { ...lotes, motivo: null };
  }

  const fase = faseDoValor(valor);

  return fase
    ? { fase, trecho, motivo: null }
    : {
        fase: "nao_confirmada",
        trecho,
        motivo: `O campo de status não diz a fase: “${valorComAcentos}”`,
      };
}

// O mesmo trecho no texto com acentos: a normalização não muda as quebras
// de linha nem os tabs, só letras dentro das linhas.
function linhasDoAchado(original, achado) {
  const antes = achado.input.slice(0, achado.index).split("\n").length - 1;
  const quantas = achado[0].split("\n").length;

  return original.split("\n").slice(antes, antes + quantas);
}

function trechoOriginal(original, achado) {
  const linhas = linhasDoAchado(original, achado);
  const [rotulo, ...resto] = linhas
    .join("\t")
    .split(/\t|:/)
    .map((parte) => parte.trim())
    .filter(Boolean);

  return `${rotulo}: ${resto.join(" ").trim()}`;
}

function valorOriginal(original, achado) {
  const linhas = linhasDoAchado(original, achado);

  return linhas[linhas.length - 1].replace(/^[ \t]*-[ \t]*/, "").trim();
}

// O fim do prazo de propostas que a página mostra, em ISO UTC, ou null.
// Licitações-e: "Limite do acolhimento de propostas"; Compras RJ:
// "Data/Hora Limite de Apresentação de Propostas".
const CAMPO_DE_ENCERRAMENTO =
  /^[ \t]*(?:limite do acolhimento de propostas|data\/hora limite de apresentacao de propostas)[ \t]*:?[ \t]*\n?[ \t]*(\d{2})\/(\d{2})\/(\d{4})[ \t]+(\d{2}):(\d{2})/m;

function encerramentoNoTexto(texto) {
  const achado = CAMPO_DE_ENCERRAMENTO.exec(semAcentosNaLinha(texto));

  if (!achado) return null;

  const [, dia, mes, ano, hora, minuto] = achado;

  return new Date(
    `${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`,
  ).toISOString();
}

// A fase observada: a origem lida com a fase confirmada num campo de
// status decide (o PNCP atrasa em relação a ela). Sem isso, vale o PNCP;
// mas "Divulgada" com aviso de suspensão publicado no PNCP não basta para
// dizer que está aberta: a suspensão pode ainda valer.
function faseObservada(r) {
  if (
    r.origem?.resultado === "lida" &&
    FASES_CONFIRMADAS.includes(r.origem.fase)
  ) {
    return { fase: r.origem.fase, fonte: "origem" };
  }

  const fase = r.pncp?.fase ?? "desconhecida";
  const suspensao = (r.pncp?.avisos ?? []).some((aviso) =>
    /suspens/.test(semAcentos(aviso.titulo)),
  );

  if (fase === "aberta" && suspensao) {
    return {
      fase: "nao_confirmada",
      fonte: "pncp",
      motivo:
        "Divulgada no PNCP, mas com aviso de suspensão publicado e a origem não confirmou a reabertura",
    };
  }

  return { fase, fonte: "pncp" };
}

const DATA_E_HORA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// "25/11/2026 08:30", no horário de Brasília; "—" sem data.
function dataHora(momento) {
  if (!momento) return "—";

  return DATA_E_HORA.format(new Date(momento)).replace(",", "");
}

const NOMES_DO_RESULTADO = {
  lida: "lida",
  sem_link: "sem link",
  pagina_inicial: "link aponta para a página inicial",
  bloqueada_captcha: "bloqueada (hCaptcha)",
  bloqueada_cloudflare: "bloqueada (Cloudflare)",
  erro: "erro",
};

function celula(texto) {
  return String(texto ?? "—")
    .replaceAll("|", "\\|")
    .replace(/\s+/g, " ")
    .trim();
}

function hostDoLink(url) {
  return hostDe(url)?.hostname ?? url;
}

const CABECALHO = [
  "Nº de controle PNCP",
  "Modalidade",
  "Órgão",
  "Abertura (PNCP)",
  "Encerramento (PNCP)",
  "Encerramento (feed)",
  "Fase no PNCP",
  "Verificado no PNCP",
  "Plataforma de origem",
  "Fase na origem",
  "Encerramento (origem)",
  "Verificado na origem",
  "Fase observada",
  "Decisão do Shoyu",
];

function cabecalhoDaTabela() {
  return [
    `| ${CABECALHO.join(" | ")} |`,
    `| ${CABECALHO.map(() => "---").join(" | ")} |`,
  ].join("\n");
}

// Uma linha da tabela do README. Datas no horário de Brasília.
function linhaDaTabela(r) {
  const origem = r.origem ?? {};
  const plataforma = r.urls?.origem
    ? `[${hostDoLink(r.urls.origem)}](${r.urls.origem}): ${NOMES_DO_RESULTADO[origem.resultado] ?? origem.resultado}${origem.como === "navegador" ? " no navegador" : ""}`
    : `sem link: ${r.urls?.motivo_sem_origem}`;
  const faseNaOrigem = FASES_CONFIRMADAS.includes(origem.fase)
    ? `${origem.fase}${origem.texto ? ` (“${origem.texto}”)` : ""}`
    : origem.fase;
  const observada = r.fase_observada
    ? `**${r.fase_observada.fase}** (${r.fase_observada.fonte === "origem" ? "origem" : "PNCP"})`
    : "—";
  const shoyu = r.shoyu?.status ?? "aberto (sem impedimento)";

  return `| ${[
    `[${r.numero_controle_pncp}](${r.urls?.pncp})`,
    r.modalidade,
    `${r.orgao} (${r.uf})`,
    dataHora(r.pncp?.abertura),
    dataHora(r.pncp?.encerramento),
    dataHora(r.feed?.encerramento),
    `${r.pncp?.fase} (${r.pncp?.motivo})`,
    dataHora(r.pncp?.verificado_em),
    plataforma,
    faseNaOrigem,
    dataHora(origem.encerramento),
    origem.verificado_em ? dataHora(origem.verificado_em) : "—",
    observada,
    shoyu,
  ]
    .map(celula)
    .join(" | ")} |`;
}

exports.FASES = FASES;
exports.RESULTADOS_DA_ORIGEM = RESULTADOS_DA_ORIGEM;
exports.camposFaltando = camposFaltando;
exports.FASES_CONFIRMADAS = FASES_CONFIRMADAS;
exports.deBrasilia = deBrasilia;
exports.resumoDosItens = resumoDosItens;
exports.pncpDoJsonCru = pncpDoJsonCru;
exports.faseNoPncp = faseNoPncp;
exports.encerramentoNoTexto = encerramentoNoTexto;
exports.resultadoDaOrigem = resultadoDaOrigem;
exports.faseNoTexto = faseNoTexto;
exports.faseObservada = faseObservada;
exports.dataHora = dataHora;
exports.cabecalhoDaTabela = cabecalhoDaTabela;
exports.linhaDaTabela = linhaDaTabela;
