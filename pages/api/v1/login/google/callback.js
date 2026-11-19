import google from "infra/google.js";
import loginGoogle from "models/login-google.js";
import sessao from "models/sessao.js";

// GET /api/v1/login/google/callback: a volta do Google. Entrou: abre a
// sessão e vai para a página inicial. Não entrou: volta a /entrar com o
// aviso.
async function voltaDoGoogle(request, response) {
  response.setHeader("Cache-Control", "no-store");

  let conta = null;

  try {
    conta = await loginGoogle.concluir({
      query: request.query,
      cookies: request.cookies,
    });
  } catch (erro) {
    if (!(erro instanceof google.ErroLoginGoogle)) throw erro;

    console.error("Login com o Google:", erro.message);
  }

  if (!conta) {
    response.setHeader("Set-Cookie", loginGoogle.cookieApagado());

    return response.redirect(302, "/entrar?erro=google");
  }

  const { cookie } = await sessao.criar(conta.id);
  response.setHeader("Set-Cookie", [cookie, loginGoogle.cookieApagado()]);

  return response.redirect(302, "/");
}

export default voltaDoGoogle;
