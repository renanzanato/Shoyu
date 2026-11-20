// A fase do edital na plataforma de origem (o linkSistemaOrigem do PNCP),
// lida da página pública. O PNCP atrasa: na amostra de 19/11/2026 e nas
// páginas de 20/11/2026, editais "divulgados" no PNCP já estavam
// cancelados, homologados ou em habilitação na origem.
//
// Só as plataformas que entregam a fase no HTML, sem captcha nem desafio
// do Cloudflare: o Shoyu não contorna nenhum bloqueio. Função pura.

const textoUtil = require("./texto.js");

const ENTIDADES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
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

// As fases, pelo texto da plataforma sem acentos e em minúsculas. O que
// não estiver aqui fica "desconhecida" e não decide nada.
const ABERTA = [
  "recebendo propostas",
  "aguardando inicio de recebimento de propostas",
  "pre qualificacao iniciada",
  "recepcao de propostas",
];
const SUSPENSA = /suspens/;
const ENCERRADA =
  /cancelad|revogad|anulad|desert|fracassad|finaliza|homologad|adjudicad|sessao publica|disputa|habilitacao|julgamento|analise|recurso|encerrad|conclui|contratad/;

const DESCONHECIDA = { fase: "desconhecida", texto: null, encerramento: null };

function encontrarPlataforma(link) {
  if (typeof link !== "string") return null;

  let host;

  try {
    const url = new URL(link);

    if (!["http:", "https:"].includes(url.protocol)) return null;

    host = url.hostname.toLowerCase();
  } catch {
    return null;
  }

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

function classificar(textoDaFase) {
  const normalizado = textoUtil
    .normalizar(textoDaFase)
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (ABERTA.includes(normalizado)) return "aberta";
  if (SUSPENSA.test(normalizado)) return "suspensa";
  if (ENCERRADA.test(normalizado)) return "encerrada";

  return "desconhecida";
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

// A data de um marco da linha do tempo do Portal de Compras Públicas.
function marcoDoPortal(pagina, titulo) {
  const marco = new RegExp(
    `class="title">\\s*${titulo}\\s*</p>\\s*<p[^>]*class="date">([^<]*)<`,
  ).exec(pagina)?.[1];

  return dataDeBrasilia(marco);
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
        : undefined,
    };
  }

  return {
    texto,
    encerramento: marcoDoPortal(
      pagina,
      "Limite p\\/ Recebimento das Propostas",
    ),
  };
}

function campoDaBll(pagina, id) {
  const campo = new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`).exec(pagina)?.[0];

  return textoDe(/\bvalue="([^"]*)"/.exec(campo ?? "")?.[1]);
}

function lerBll(pagina) {
  return {
    texto: campoDaBll(pagina, "Status"),
    // "FIM REC. PROPOSTA" na tela.
    encerramento: dataDeBrasilia(campoDaBll(pagina, "ProposalAnalysisStart")),
  };
}

// A fase do edital na página da plataforma de origem: { fase, texto,
// encerramento }. fase: "aberta" (recebendo ou para receber propostas),
// "suspensa", "encerrada" ou "desconhecida" (não deu para ler, ou o texto
// ainda não é conhecido; o texto vem junto, para ampliar a lista).
function ler(link, pagina) {
  const encontrada = encontrarPlataforma(link);

  if (!encontrada || typeof pagina !== "string") return { ...DESCONHECIDA };

  const lida = encontrada.ler(pagina);

  if (!lida.texto) return { ...DESCONHECIDA };

  return {
    fase: lida.fase ?? classificar(lida.texto),
    texto: lida.texto,
    encerramento: lida.encerramento,
  };
}

exports.PLATAFORMAS = PLATAFORMAS.map(({ id, nome }) => ({ id, nome }));
exports.DOMINIOS = PLATAFORMAS.flatMap(({ dominios }) => dominios);
exports.plataforma = plataforma;
exports.ler = ler;
