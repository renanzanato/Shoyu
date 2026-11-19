const crypto = require("node:crypto");
const cookies = require("../infra/cookies.js");
const google = require("../infra/google.js");
const usuario = require("./usuario.js");

// Entrar com o Google: o Shoyu manda a pessoa ao Google (iniciar) e o
// Google a devolve com um código (concluir).
//
// O cookie shoyu_login_google guarda, por 10 minutos:
// - state: confere que a volta é deste navegador (sem ele, outro site
//   poderia fazer você entrar na conta dele);
// - o verificador do PKCE: só quem o tem troca o código pelo token;
// - nonce: confere que o token é deste login, não de um antigo.
const NOME_DO_COOKIE = "shoyu_login_google";
const VALIDADE_EM_SEGUNDOS = 10 * 60;

function aleatorio() {
  return crypto.randomBytes(32).toString("base64url");
}

function iniciar() {
  const state = aleatorio();
  const verificador = aleatorio();
  const nonce = aleatorio();
  const codeChallenge = crypto
    .createHash("sha256")
    .update(verificador)
    .digest("base64url");

  return {
    url: google.urlDeAutorizacao({ state, codeChallenge, nonce }),
    cookie: cookies.criar(
      NOME_DO_COOKIE,
      [state, verificador, nonce].join("."),
      {
        segundos: VALIDADE_EM_SEGUNDOS,
      },
    ),
  };
}

function iguais(a, b) {
  const textoA = Buffer.from(String(a ?? ""));
  const textoB = Buffer.from(String(b ?? ""));

  return (
    textoA.length > 0 &&
    textoA.length === textoB.length &&
    crypto.timingSafeEqual(textoA, textoB)
  );
}

// Na volta do Google: devolve quem entrou, ou null se a pessoa desistiu ou
// a volta não é deste navegador. Problema com o Google lança
// google.ErroLoginGoogle.
async function concluir({ query, cookies: recebidos }) {
  const [state, verificador, nonce] = String(
    recebidos?.[NOME_DO_COOKIE] ?? "",
  ).split(".");

  if (query.error || !query.code || !verificador || !nonce) return null;
  if (!iguais(query.state, state)) return null;

  const pessoa = await google.trocarCodigo({
    code: String(query.code),
    codeVerifier: verificador,
    nonce,
  });

  return usuario.entrarComGoogle(pessoa);
}

function cookieApagado() {
  return cookies.apagar(NOME_DO_COOKIE);
}

exports.iniciar = iniciar;
exports.concluir = concluir;
exports.cookieApagado = cookieApagado;
