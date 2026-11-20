// Baixa a página pública do edital na plataforma de origem
// (models/conferencia-na-origem.js). Só páginas abertas a qualquer
// visitante: o Shoyu não contorna captcha nem desafio do Cloudflare.

// Uma plataforma que trava não pode segurar a rodada inteira.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 30_000;

const CABECALHOS = {
  "User-Agent": "Mozilla/5.0 (compatible; Shoyu)",
  Accept: "text/html",
  "Accept-Language": "pt-BR",
};

// O HTML da página. Falha com o status se a plataforma não responder 2xx.
async function baixar(url) {
  const resposta = await fetch(url, {
    headers: CABECALHOS,
    redirect: "follow",
    signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
  });

  if (!resposta.ok) {
    throw new Error(`A plataforma respondeu com status ${resposta.status}`);
  }

  return await resposta.text();
}

exports.baixar = baixar;
