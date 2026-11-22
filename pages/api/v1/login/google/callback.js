import google from "infra/google.js";
import loginGoogle from "models/login-google.js";
import sessao from "models/sessao.js";

// GET /api/v1/login/google/callback: a volta do Google. Entrou: abre a
// sessão e vai para o destino escolhido no início do login (sem ele, a
// página inicial). Não entrou: volta à página de entrar com o aviso.
async function voltaDoGoogle(request, response) {
  response.setHeader("Cache-Control", "no-store");

  const destino = loginGoogle.destinoDoCookie(request.cookies);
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

    return response.redirect(
      302,
      `${loginGoogle.paginaDeEntrar(destino)}?erro=google`,
    );
  }

  const { cookie } = await sessao.criar(conta.id);
  response.setHeader("Set-Cookie", [cookie, loginGoogle.cookieApagado()]);

  return response.redirect(302, destino);
}

export default voltaDoGoogle;
