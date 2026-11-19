import google from "infra/google.js";
import loginGoogle from "models/login-google.js";

// GET /api/v1/login/google: o botão "Continuar com Google" é um link para
// cá. Manda a pessoa ao Google, que a devolve em ./callback.
function irAoGoogle(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!google.configurado()) {
    return response.redirect(302, "/entrar?erro=google");
  }

  const { url, cookie } = loginGoogle.iniciar();
  response.setHeader("Set-Cookie", cookie);

  return response.redirect(302, url);
}

export default irAoGoogle;
