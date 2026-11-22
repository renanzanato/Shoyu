import google from "infra/google.js";
import loginGoogle from "models/login-google.js";

// GET /api/v1/login/google?destino=/prototipo/app: o botão "Continuar com
// Google" é um link para cá. Manda a pessoa ao Google, que a devolve em
// ./callback; de lá ela vai para o destino (só caminhos deste site; sem
// destino, a página inicial).
function irAoGoogle(request, response) {
  response.setHeader("Cache-Control", "no-store");

  const destino = loginGoogle.destinoSeguro(request.query?.destino);

  if (!google.configurado()) {
    return response.redirect(
      302,
      `${loginGoogle.paginaDeEntrar(destino)}?erro=google`,
    );
  }

  const { url, cookie } = loginGoogle.iniciar({ destino });
  response.setHeader("Set-Cookie", cookie);

  return response.redirect(302, url);
}

export default irAoGoogle;
