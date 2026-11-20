// Ferramenta de medição (não é código da aplicação): o registro de cada
// edital da amostra do feed comparada com o PNCP e com a plataforma de
// origem (README.md). Funções puras; quem consulta o PNCP e a origem é
// comparar-amostra.mjs.
//
// Cada edital registra: número de controle PNCP, URLs públicas (PNCP e
// origem, ou o motivo de não haver a da origem), modalidade, datas e
// horários (no feed e no PNCP; o encerramento da origem quando ela mostra),
// a fase observada em cada fonte e o horário de cada verificação.

const FASES = ["aberta", "suspensa", "encerrada", "desconhecida"];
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

// A fase pelo que o PNCP publica: situação da compra, itens e prazo.
// { fase, motivo }.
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

  if (Number(pncp.valor_homologado) > 0) {
    return { fase: "encerrada", motivo: "Valor homologado publicado" };
  }
  if (Number(itens.com_resultado) > 0) {
    return {
      fase: "encerrada",
      motivo: `${itens.com_resultado} de ${itens.total} itens com resultado`,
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

  return {
    fase: "aberta",
    motivo: `${pncp.situacao}, sem item com resultado e com prazo no futuro`,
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
// (models/fase-na-origem.js), aberta no navegador. { fase, trecho }.
const PADROES_DE_FASE = [
  ["suspensa", /suspens/],
  [
    "encerrada",
    /homologad|adjudicad|revogad|anulad|fracassad|desert|cancelad|finalizad|encerrad|conclui|em disputa|habilitacao|julgamento|recurso/,
  ],
  [
    "aberta",
    /acolhimento de propostas|recebendo propostas|recebimento de propostas|recepcao de propostas|propostas abertas|publicad[oa]/,
  ],
];

function faseNoTexto(texto) {
  const normalizado = semAcentos(texto);

  for (const [fase, padrao] of PADROES_DE_FASE) {
    const achado = padrao.exec(normalizado);

    if (achado) {
      const inicio = Math.max(0, achado.index - 60);

      return {
        fase,
        trecho: normalizado.slice(inicio, achado.index + 80).trim(),
      };
    }
  }

  return { fase: "desconhecida", trecho: null };
}

// A fase observada: a origem lida com fase conhecida decide (o PNCP atrasa
// em relação a ela); sem isso, vale o PNCP.
function faseObservada(r) {
  if (r.origem?.resultado === "lida" && r.origem.fase !== "desconhecida") {
    return { fase: r.origem.fase, fonte: "origem" };
  }

  return { fase: r.pncp?.fase ?? "desconhecida", fonte: "pncp" };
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
  const faseNaOrigem =
    origem.fase === "desconhecida"
      ? "desconhecida"
      : `${origem.fase}${origem.texto ? ` (“${origem.texto}”)` : ""}`;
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
exports.faseNoPncp = faseNoPncp;
exports.resultadoDaOrigem = resultadoDaOrigem;
exports.faseNoTexto = faseNoTexto;
exports.faseObservada = faseObservada;
exports.dataHora = dataHora;
exports.cabecalhoDaTabela = cabecalhoDaTabela;
exports.linhaDaTabela = linhaDaTabela;
