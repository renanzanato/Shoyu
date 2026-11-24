// Baixa a página pública do edital na plataforma de origem
// (models/conferencia-na-origem.js). Só páginas abertas a qualquer
// visitante: o Shoyu não contorna captcha nem desafio do Cloudflare.
//
// Quando não dá para ler, falha com um erro que diz por quê (erro.motivo),
// para o model registrar o motivo e não promover a falha a confirmação:
// - "timeout": a plataforma não respondeu a tempo;
// - "limite_de_consulta": 429, ou 503 com Retry-After (erro.retomarEm);
// - "bloqueado": captcha ou desafio do Cloudflare (403, ou a página do
//   desafio);
// - "link_indisponivel": 404, 410, 5xx, DNS, conexão recusada.

// Uma plataforma que trava não pode segurar a rodada inteira.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 30_000;

const CABECALHOS = {
  "User-Agent": "Mozilla/5.0 (compatible; Shoyu)",
  Accept: "text/html",
  "Accept-Language": "pt-BR",
};

// A página do desafio do Cloudflare, que pode vir até com status 200 no
// lugar do edital.
const DESAFIO_DO_CLOUDFLARE =
  /cf-chl-|challenge-platform|<title>just a moment\.\.\.<\/title>|attention required! \| cloudflare/i;
// Captcha numa resposta de erro. Num 200 não serve de sinal: a página da
// BLL traz um reCAPTCHA para baixar documentos e mostra a fase normalmente.
const CAPTCHA = /hcaptcha|g-recaptcha|captcha/i;

class ErroDaOrigem extends Error {
  constructor(motivo, mensagem, { status = null, retomarEm = null } = {}) {
    super(mensagem);

    this.name = "ErroDaOrigem";
    this.motivo = motivo;
    this.status = status;
    this.retomarEm = retomarEm;
  }
}

// Retry-After em segundos ou em data HTTP. null se não vier ou não der
// para ler.
function retomarEm(valor, agora) {
  if (!valor) return null;

  if (/^\d+$/.test(valor.trim())) {
    return new Date(agora.getTime() + Number(valor.trim()) * 1000);
  }

  const data = new Date(valor);

  return Number.isNaN(data.getTime()) ? null : data;
}

function erroDoStatus(resposta, corpo, agora) {
  const { status } = resposta;
  const mensagem = `A plataforma respondeu com status ${status}`;
  const retryAfter = resposta.headers.get("retry-after");

  if (status === 429 || (status === 503 && retryAfter)) {
    return new ErroDaOrigem("limite_de_consulta", mensagem, {
      status,
      retomarEm: retomarEm(retryAfter, agora),
    });
  }

  if (
    status === 403 ||
    DESAFIO_DO_CLOUDFLARE.test(corpo) ||
    CAPTCHA.test(corpo)
  ) {
    return new ErroDaOrigem("bloqueado", mensagem, { status });
  }

  return new ErroDaOrigem("link_indisponivel", mensagem, { status });
}

// { html, urlFinal }. Falha com ErroDaOrigem se não deu para ler.
async function baixar(url, { agora = () => new Date() } = {}) {
  let resposta;

  try {
    resposta = await fetch(url, {
      headers: CABECALHOS,
      redirect: "follow",
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (falha) {
    if (falha.name === "TimeoutError" || falha.name === "AbortError") {
      throw new ErroDaOrigem(
        "timeout",
        `A plataforma não respondeu em ${TEMPO_MAXIMO_DA_CHAMADA_MS / 1000} s`,
      );
    }

    throw new ErroDaOrigem(
      "link_indisponivel",
      `Não foi possível abrir a página: ${falha.cause?.code ?? falha.message}`,
    );
  }

  let corpo;

  try {
    corpo = await resposta.text();
  } catch (falha) {
    throw new ErroDaOrigem(
      falha.name === "TimeoutError" ? "timeout" : "link_indisponivel",
      `A página não chegou inteira: ${falha.message}`,
    );
  }

  if (!resposta.ok) throw erroDoStatus(resposta, corpo, agora());

  // 200 com a página do desafio no lugar do edital.
  if (DESAFIO_DO_CLOUDFLARE.test(corpo)) {
    throw new ErroDaOrigem(
      "bloqueado",
      "A plataforma pediu captcha ou desafio de segurança",
      { status: resposta.status },
    );
  }

  return { html: corpo, urlFinal: resposta.url || url };
}

exports.ErroDaOrigem = ErroDaOrigem;
exports.baixar = baixar;
