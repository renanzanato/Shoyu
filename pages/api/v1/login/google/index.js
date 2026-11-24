import google from "infra/google.js";
import loginGoogle from "models/login-google.js";

// GET /api/v1/login/google?destino=/app: o botão "Continuar com
// Google" é um link para cá. Manda a pessoa ao Google, que a devolve em
// ./callback; de lá ela vai para o destino (só caminhos deste site; sem
// destino, o painel).
function irAoGoogle(request, response) {
  response.setHeader("Cache-Control", "no-store");

  const destino = loginGoogle.destinoSeguro(request.query?.destino);

  if (!google.configurado()) {
    return response.redirect(
      302,
      `${loginGoogle.PAGINA_DE_ENTRAR}?erro=google`,
    );
  }

  const { url, cookie } = loginGoogle.iniciar({ destino });
  response.setHeader("Set-Cookie", cookie);

  return response.redirect(302, url);
}

export default irAoGoogle;
