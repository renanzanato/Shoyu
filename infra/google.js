// Login com o Google (OpenID Connect, fluxo de código com PKCE). Só as
// chamadas ao Google; o vai e volta com cookies fica em
// models/login-google.js.
//
// Precisa de GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (criados no Google
// Cloud Console) e de SHOYU_URL, o endereço público do Shoyu, para montar
// o endereço de volta. Ver docs/login.md.
//
// A assinatura do id_token não é conferida: ele vem direto do endpoint de
// token do Google, por HTTPS, em troca do código e do segredo (OpenID
// Connect Core, 3.1.3.7). Emissor, aplicativo, validade e nonce são.
const URL_DE_AUTORIZACAO = "https://accounts.google.com/o/oauth2/v2/auth";
const URL_DO_TOKEN = "https://oauth2.googleapis.com/token";
const CAMINHO_DO_LOGIN = "/api/v1/login/google";
const EMISSORES = ["https://accounts.google.com", "accounts.google.com"];

const TEMPO_MAXIMO_DA_CHAMADA_MS = 10_000;

class ErroLoginGoogle extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroLoginGoogle";
  }
}

function configurado() {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
    process.env.GOOGLE_CLIENT_SECRET &&
    process.env.SHOYU_URL,
  );
}

function enderecoDeVolta() {
  return new URL(`${CAMINHO_DO_LOGIN}/callback`, process.env.SHOYU_URL).href;
}

// A rota inicial grava o cookie que o navegador manda de volta no callback.
// As duas precisam estar no mesmo host, inclusive entre localhost e 127.0.0.1.
function urlDeInicio() {
  return configurado()
    ? new URL(CAMINHO_DO_LOGIN, process.env.SHOYU_URL).href
    : null;
}

function urlDeAutorizacao({ state, codeChallenge, nonce }) {
  const url = new URL(URL_DE_AUTORIZACAO);

  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: enderecoDeVolta(),
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    nonce,
    // Quem tem mais de uma conta Google escolhe com qual entrar.
    prompt: "select_account",
  }).toString();

  return url.href;
}

function lerIdToken(idToken) {
  try {
    return JSON.parse(
      Buffer.from(String(idToken).split(".")[1], "base64url").toString(),
    );
  } catch {
    throw new ErroLoginGoogle("O Google devolveu um id_token ilegível.");
  }
}

// Troca o código da volta pelo id_token e devolve quem entrou:
// { googleId, email, nome }.
async function trocarCodigo({ code, codeVerifier, nonce }) {
  let resposta;

  try {
    resposta = await fetch(URL_DO_TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: enderecoDeVolta(),
      }).toString(),
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (erro) {
    throw new ErroLoginGoogle(`O Google não respondeu: ${erro.message}`);
  }

  const corpo = await resposta.json().catch(() => ({}));

  if (!resposta.ok) {
    throw new ErroLoginGoogle(
      `O Google recusou o código (${resposta.status}): ${corpo.error ?? "sem detalhe"}`,
    );
  }

  const dados = lerIdToken(corpo.id_token);

  if (!EMISSORES.includes(dados.iss)) {
    throw new ErroLoginGoogle(`id_token de outro emissor: ${dados.iss}`);
  }
  if (dados.aud !== process.env.GOOGLE_CLIENT_ID) {
    throw new ErroLoginGoogle("id_token de outro aplicativo.");
  }
  if (!(dados.exp * 1000 > Date.now())) {
    throw new ErroLoginGoogle("id_token vencido.");
  }
  if (!nonce || dados.nonce !== nonce) {
    throw new ErroLoginGoogle("id_token de outro login (nonce diferente).");
  }
  if (!dados.sub) {
    throw new ErroLoginGoogle("id_token sem o id da conta.");
  }

  return {
    googleId: String(dados.sub),
    email: dados.email_verified === true ? dados.email : null,
    nome: dados.name ?? null,
  };
}

exports.ErroLoginGoogle = ErroLoginGoogle;
exports.configurado = configurado;
exports.urlDeInicio = urlDeInicio;
exports.urlDeAutorizacao = urlDeAutorizacao;
exports.trocarCodigo = trocarCodigo;
