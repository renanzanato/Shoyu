const crypto = require("node:crypto");
const database = require("../infra/database.js");
const cookies = require("../infra/cookies.js");
const usuario = require("./usuario.js");

// A sessão de quem entrou: um token aleatório no cookie shoyu_sessao
// (httpOnly) e, no banco, só o hash dele. Dura 30 dias desde a última vez
// que a pessoa abriu o Shoyu: quem usa sempre não precisa entrar de novo.
const NOME_DO_COOKIE = "shoyu_sessao";
const DURACAO_EM_SEGUNDOS = 30 * 24 * 60 * 60;

function hash(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function cookie(token) {
  return cookies.criar(NOME_DO_COOKIE, token, {
    segundos: DURACAO_EM_SEGUNDOS,
  });
}

function cookieApagado() {
  return cookies.apagar(NOME_DO_COOKIE);
}

// Abre uma sessão e devolve { token, cookie } (o Set-Cookie dela).
async function criar(usuarioId) {
  const token = crypto.randomBytes(32).toString("base64url");

  // Arruma a casa: as sessões vencidas não servem para nada.
  await database.query("DELETE FROM sessoes WHERE expira_em < now();");
  await database.query({
    text: `
      INSERT INTO sessoes (usuario_id, token_hash, expira_em)
      VALUES ($1, $2, now() + make_interval(secs => $3));
    `,
    values: [usuarioId, hash(token), DURACAO_EM_SEGUNDOS],
  });

  return { token, cookie: cookie(token) };
}

// Quem é o dono do token, ou null. Uma sessão válida é renovada.
async function usuarioDoToken(token) {
  if (!token) return null;

  const resultado = await database.query({
    text: `
      WITH renovada AS (
        UPDATE sessoes
        SET expira_em = now() + make_interval(secs => $2)
        WHERE token_hash = $1 AND expira_em > now()
        RETURNING usuario_id
      )
      SELECT usuarios.* FROM usuarios JOIN renovada ON renovada.usuario_id = usuarios.id;
    `,
    values: [hash(token), DURACAO_EM_SEGUNDOS],
  });

  return resultado.rows[0] ? usuario.publico(resultado.rows[0]) : null;
}

// Quem entrou, pelo cookie da requisição.
function usuarioDaRequisicao(request) {
  return usuarioDoToken(request.cookies?.[NOME_DO_COOKIE]);
}

async function apagar(token) {
  if (!token) return;

  await database.query({
    text: "DELETE FROM sessoes WHERE token_hash = $1;",
    values: [hash(token)],
  });
}

exports.NOME_DO_COOKIE = NOME_DO_COOKIE;
exports.criar = criar;
exports.usuarioDoToken = usuarioDoToken;
exports.usuarioDaRequisicao = usuarioDaRequisicao;
exports.apagar = apagar;
exports.cookie = cookie;
exports.cookieApagado = cookieApagado;
