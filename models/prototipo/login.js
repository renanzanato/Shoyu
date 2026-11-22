// As props das telas de entrar e de criar conta do protótipo. Roda só no
// servidor (getServerSideProps). Sem cadastro e sem senha: quem entra pela
// primeira vez já ganha a conta (docs/login.md).

import google from "infra/google.js";
import whatsapp from "infra/whatsapp.js";
import loginWhatsapp from "models/login-whatsapp.js";
import sessao from "models/sessao.js";

export const PAINEL = "/prototipo/app";

export async function propsDoLogin({ req, res, query }) {
  if (await sessao.usuarioDaRequisicao(req)) {
    return { redirect: { destination: PAINEL, permanent: false } };
  }

  let loginPeloWhatsapp = null;

  if (whatsapp.configurado()) {
    const { cookie, ...login } = await loginWhatsapp.iniciar();
    res.setHeader("Set-Cookie", cookie);
    // A data vira texto: as props precisam ser JSON.
    loginPeloWhatsapp = JSON.parse(JSON.stringify(login));
  }

  const inicioDoGoogle = google.urlDeInicio();

  return {
    props: {
      google: inicioDoGoogle
        ? `${inicioDoGoogle}?destino=${encodeURIComponent(PAINEL)}`
        : null,
      whatsapp: loginPeloWhatsapp,
      erro:
        query?.erro === "google"
          ? "Não deu para entrar com o Google. Tente de novo."
          : null,
    },
  };
}
