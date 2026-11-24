// A fase do edital na plataforma de origem (o linkSistemaOrigem do PNCP),
// lida da página pública, e o que ela quer dizer para o fornecedor: se a
// plataforma está aceitando proposta nova. O PNCP atrasa: na amostra de
// 19/11/2026 e nas páginas de 20 e 22/11/2026, editais "divulgados" no
// PNCP já estavam homologados, em habilitação ou suspensos na origem.
//
// Só as plataformas que entregam a fase no HTML, sem captcha nem desafio
// do Cloudflare: o Shoyu não contorna nenhum bloqueio. A escolha (volume no
// feed, fonte disponível) está em docs/fase-na-origem.md. Função pura.
//
// Estados (o que o resto do Shoyu usa):
// - "aceitando": a plataforma confirma que recebe propostas agora;
// - "nao_aceitando": a plataforma confirma uma fase que impede proposta
//   nova (fase "encerrada" ou "suspensa");
// - "nao_confirmado": não deu para saber. Nunca vira confirmação: o motivo
//   vai junto, e o texto lido também, para ampliar as listas.

const textoUtil = require("./texto.js");

const ENTIDADES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

// Por que não deu para confirmar, ou por que não aceita, em palavras.
const MOTIVOS = {
  sem_link: "o PNCP não informa o link da plataforma de origem",
  link_invalido: "o link da plataforma de origem informado no PNCP é inválido",
  sem_integracao: "o Shoyu ainda não lê a fase nesta plataforma",
  formato_desconhecido: "a página da plataforma não mostrou a fase",
  fase_desconhecida: "a fase mostrada pela plataforma ainda não é conhecida",
  pagina_de_outro_processo:
    "a página aberta não é a deste edital (número do processo diferente)",
  identidade_nao_conferida:
    "não deu para conferir se a página é deste edital (o PNCP não informa o número)",
  prazo_da_plataforma_passou:
    "a plataforma ainda mostra a recepção, mas o prazo de propostas dela já passou",
  timeout: "a plataforma não respondeu a tempo",
  limite_de_consulta: "a plataforma pediu para esperar antes de nova consulta",
  bloqueado: "a plataforma exige captcha ou desafio de segurança",
  link_indisponivel: "a página da plataforma não abriu",
  nao_conferido: "a fase ainda não foi conferida na plataforma",
  confirmacao_vencida: "a última confirmação na plataforma venceu",
  republicado_no_pncp:
    "o edital mudou no PNCP depois da última confirmação na plataforma",
};

// O texto de um pedaço de HTML: entidades decodificadas e espaços
// arrumados. null se vazio.
function textoDe(trecho) {
  if (typeof trecho !== "string") return null;

  const limpo = trecho
    .replace(/&#(\d+);/g, (_, codigo) => String.fromCodePoint(Number(codigo)))
    .replace(/&#x([0-9a-f]+);/gi, (_, codigo) =>
      String.fromCodePoint(parseInt(codigo, 16)),
    )
    .replace(/&([a-z]+);/gi, (entidade, nome) => ENTIDADES[nome] ?? entidade)
    .replace(/\s+/g, " ")
    .trim();

  return limpo === "" ? null : limpo;
}

function normalizarFase(texto) {
  return textoUtil
    .normalizar(texto)
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// "23/11/2026 às 11:59" ou "23/11/2026 11:59", no horário de Brasília.
function dataDeBrasilia(texto) {
  const partes = /(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2}):(\d{2})/.exec(
    texto ?? "",
  );

  if (!partes) return null;

  const [, dia, mes, ano, hora, minuto] = partes;

  return new Date(`${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`);
}

// ---------------------------------------------------------------------
// Portal de Compras Públicas

// A data de um marco da linha do tempo do Portal de Compras Públicas.
function marcoDoPortal(pagina, titulo) {
  const marco = new RegExp(
    `class="title">\\s*${titulo}\\s*</p>\\s*<p[^>]*class="date">([^<]*)<`,
  ).exec(pagina)?.[1];

  return dataDeBrasilia(marco);
}

// As fases do PCP pelo texto sem acentos e em minúsculas. A lista das
// abertas é exata; as que impedem proposta vêm por palavra, como desde a
// amostra de 19/11/2026 (o PCP ainda não teve o mapa completo levantado).
const ABERTAS_NO_PCP = [
  "recebendo propostas",
  "aguardando inicio de recebimento de propostas",
  "pre qualificacao iniciada",
];
const SUSPENSA_NO_PCP = /suspens/;
const ENCERRADA_NO_PCP =
  /cancelad|revogad|anulad|desert|fracassad|finaliza|homologad|adjudicad|sessao publica|disputa|habilitacao|julgamento|analise|recurso|encerrad|conclui|contratad/;

function classificarNoPcp(normalizado) {
  if (ABERTAS_NO_PCP.includes(normalizado)) return "aberta";
  if (SUSPENSA_NO_PCP.test(normalizado)) return "suspensa";
  if (ENCERRADA_NO_PCP.test(normalizado)) return "encerrada";

  return null;
}

function lerPortalDeComprasPublicas(pagina) {
  const texto = textoDe(/class="status-text"[^>]*>([^<]*)</.exec(pagina)?.[1]);
  const fimDoCredenciamento = marcoDoPortal(pagina, "Fim do Credenciamento");

  // No credenciamento, a sessão pública iniciada é o período de credenciar,
  // até o fim do credenciamento.
  if (fimDoCredenciamento) {
    return {
      texto,
      encerramento: fimDoCredenciamento,
      fase: /sessao publica iniciada/.test(textoUtil.normalizar(texto))
        ? "aberta"
        : classificarNoPcp(normalizarFase(texto)),
    };
  }

  return {
    texto,
    encerramento: marcoDoPortal(
      pagina,
      "Limite p\\/ Recebimento das Propostas",
    ),
    fase: classificarNoPcp(normalizarFase(texto)),
  };
}

// ---------------------------------------------------------------------
// BLL e BNC (o mesmo sistema)

// O campo Status da BLL/BNC, sem acentos e em minúsculas. Lista exata:
// texto que não está aqui fica "nao_confirmado", com o texto guardado.
// Levantada nas páginas de 20 e 22/11/2026 e nas fases do sistema
// (docs/fase-na-origem.md).
const FASES_NA_BLL = {
  "recepcao de propostas": "aberta",
  suspenso: "suspensa",
  suspensa: "suspensa",
  "analise de propostas": "encerrada",
  "em analise": "encerrada",
  "aguardando disputa": "encerrada",
  disputa: "encerrada",
  "em disputa": "encerrada",
  habilitacao: "encerrada",
  "em habilitacao": "encerrada",
  julgamento: "encerrada",
  "em julgamento": "encerrada",
  recurso: "encerrada",
  "em recurso": "encerrada",
  "prazo de recurso": "encerrada",
  "intencao de recurso": "encerrada",
  adjudicado: "encerrada",
  adjudicacao: "encerrada",
  homologado: "encerrada",
  homologacao: "encerrada",
  "em finalizacao": "encerrada",
  finalizado: "encerrada",
  encerrado: "encerrada",
  deserto: "encerrada",
  fracassado: "encerrada",
  cancelado: "encerrada",
  revogado: "encerrada",
  anulado: "encerrada",
};

function campoDaBll(pagina, id) {
  const campo = new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`).exec(pagina)?.[0];

  return textoDe(/\bvalue="([^"]*)"/.exec(campo ?? "")?.[1]);
}

// O processo para comparar: as partes de letras e dígitos, sem acento, em
// minúsculas e sem zeros à esquerda. "RSD-020116/006321/2026", "rsd 20116
// 6321 2026" e "0534/2025" x "534/2025" são o mesmo processo.
function compacto(texto) {
  return (textoUtil.normalizar(texto ?? "").match(/[a-z]+|\d+/g) ?? [])
    .map((parte) => parte.replace(/^0+(?=\d)/, ""))
    .join(" ");
}

// O número principal: o primeiro grupo de dígitos, sem zeros à esquerda.
// "PE 093/2025" -> "93"; "0000085" -> "85"; "CN-016-2026" -> "16".
function numeroPrincipal(texto) {
  const digitos = /\d+/.exec(texto ?? "")?.[0];

  if (!digitos) return null;

  return digitos.replace(/^0+(?=\d)/, "");
}

// A página é deste edital? Na BLL/BNC, AdmNumber é o processo e Number é o
// número da compra: em 44 de 44 editais conferidos em 22/11/2026, o
// processo do PNCP era igual ao AdmNumber. Com o processo dos dois lados,
// ele decide; sem ele, o número da compra.
function identidadeNaBll(pagina, edital) {
  const processoNaPagina = compacto(campoDaBll(pagina, "AdmNumber"));
  const processoNoPncp = compacto(edital?.processo);

  if (processoNaPagina && processoNoPncp) {
    return processoNaPagina === processoNoPncp
      ? "confere"
      : "pagina_de_outro_processo";
  }

  const numeroNaPagina = numeroPrincipal(campoDaBll(pagina, "Number"));
  const numeroNoPncp = numeroPrincipal(edital?.numero_compra);

  if (!numeroNaPagina || !numeroNoPncp) return "identidade_nao_conferida";

  return numeroNaPagina === numeroNoPncp
    ? "confere"
    : "pagina_de_outro_processo";
}

function lerBll(pagina, edital) {
  const texto = campoDaBll(pagina, "Status");

  return {
    texto,
    // "FIM REC. PROPOSTA" na tela.
    encerramento: dataDeBrasilia(campoDaBll(pagina, "ProposalAnalysisStart")),
    fase: FASES_NA_BLL[normalizarFase(texto)] ?? null,
    identidade: identidadeNaBll(pagina, edital),
  };
}

// ---------------------------------------------------------------------

const PLATAFORMAS = [
  {
    id: "portal_de_compras_publicas",
    nome: "Portal de Compras Públicas",
    dominios: ["portaldecompraspublicas.com.br"],
    ler: lerPortalDeComprasPublicas,
  },
  {
    id: "bll",
    nome: "BLL Compras",
    dominios: ["bllcompras.com"],
    ler: lerBll,
  },
  // A BNC usa o mesmo sistema da BLL.
  {
    id: "bnc",
    nome: "BNC Compras",
    dominios: ["bnccompras.com"],
    ler: lerBll,
  },
];

// Plataformas que aparecem no feed e que o Shoyu não lê, com o nome para
// o motivo. O Compras.gov.br não tem fonte oficial com a fase da sessão (a
// API de dados abertos espelha o PNCP) e a página pública exige hCaptcha.
const SEM_INTEGRACAO = [
  {
    nome: "Compras.gov.br",
    padrao:
      /(^|\.)(estaleiro\.serpro\.gov\.br|compras\.gov\.br|comprasnet\.gov\.br)$/,
  },
  { nome: "Licitanet", padrao: /(^|\.)licitanet\.com\.br$/ },
  { nome: "Licitar Digital", padrao: /(^|\.)licitardigital\.com\.br$/ },
  { nome: "Licitações-e (BB)", padrao: /(^|\.)licitacoes-e2?\.bb\.com\.br$/ },
  { nome: "Pregão Banrisul", padrao: /(^|\.)pregaobanrisul\.com\.br$/ },
];

function hostDoLink(link) {
  if (typeof link !== "string" || link.trim() === "") return { vazio: true };

  try {
    const url = new URL(link.trim());

    if (!["http:", "https:"].includes(url.protocol)) return { invalido: true };

    return { host: url.hostname.toLowerCase() };
  } catch {
    return { invalido: true };
  }
}

function encontrarPlataforma(link) {
  const { host } = hostDoLink(link);

  if (!host) return null;

  return (
    PLATAFORMAS.find(({ dominios }) =>
      dominios.some(
        (dominio) => host === dominio || host.endsWith(`.${dominio}`),
      ),
    ) ?? null
  );
}

// { id, nome } da plataforma que o Shoyu lê, ou null.
function plataforma(link) {
  const encontrada = encontrarPlataforma(link);

  return encontrada ? { id: encontrada.id, nome: encontrada.nome } : null;
}

function naoConfirmado(motivo, extra = {}) {
  return {
    estado: "nao_confirmado",
    fase: "desconhecida",
    texto: null,
    encerramento: null,
    motivo,
    ...extra,
  };
}

// O "nao_confirmado" de um edital cuja plataforma o Shoyu não lê:
// { estado, fase, texto, encerramento, motivo, plataforma } (plataforma: o
// nome, quando conhecido, ou o endereço). null se a plataforma é lida.
function semIntegracao(link) {
  const { host, vazio, invalido } = hostDoLink(link);

  if (vazio) return naoConfirmado("sem_link", { plataforma: null });
  if (invalido) return naoConfirmado("link_invalido", { plataforma: null });
  if (encontrarPlataforma(link)) return null;

  const conhecida = SEM_INTEGRACAO.find(({ padrao }) => padrao.test(host));

  return naoConfirmado("sem_integracao", {
    plataforma: conhecida?.nome ?? host.replace(/^www\./, ""),
  });
}

// O estado do edital pela página da plataforma de origem: { estado, fase,
// texto, encerramento, motivo }. `edital` ({ numero_compra, processo })
// confere que a página é dele, nas plataformas que mostram o número.
// `agora` decide se o prazo de propostas da plataforma já passou.
function ler(link, pagina, { edital = null, agora = new Date() } = {}) {
  const encontrada = encontrarPlataforma(link);

  if (!encontrada) return semIntegracao(link);
  if (typeof pagina !== "string") return naoConfirmado("formato_desconhecido");

  const lida = encontrada.ler(pagina, edital);

  if (!lida.texto) return naoConfirmado("formato_desconhecido");

  const comTexto = {
    texto: lida.texto,
    encerramento: lida.encerramento ?? null,
  };

  if (lida.identidade && lida.identidade !== "confere") {
    return naoConfirmado(lida.identidade, comTexto);
  }

  if (!lida.fase) return naoConfirmado("fase_desconhecida", comTexto);

  if (lida.fase === "aberta") {
    if (lida.encerramento && lida.encerramento <= agora) {
      return {
        estado: "nao_aceitando",
        fase: "encerrada",
        ...comTexto,
        motivo: "prazo_da_plataforma_passou",
      };
    }

    return { estado: "aceitando", fase: "aberta", ...comTexto, motivo: null };
  }

  return {
    estado: "nao_aceitando",
    fase: lida.fase,
    ...comTexto,
    motivo: null,
  };
}

// O motivo em palavras, para a tela.
function explicar(motivo) {
  return MOTIVOS[motivo] ?? null;
}

exports.PLATAFORMAS = PLATAFORMAS.map(({ id, nome }) => ({ id, nome }));
exports.DOMINIOS = PLATAFORMAS.flatMap(({ dominios }) => dominios);
exports.MOTIVOS = Object.keys(MOTIVOS);
exports.plataforma = plataforma;
exports.semIntegracao = semIntegracao;
exports.ler = ler;
exports.explicar = explicar;
