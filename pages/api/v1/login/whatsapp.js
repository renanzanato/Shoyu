import whatsapp from "infra/whatsapp.js";
import limite from "infra/limite-de-uso.js";
import loginWhatsapp from "models/login-whatsapp.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";

// POST /api/v1/login/whatsapp: começa um login pelo WhatsApp. Devolve o
// código, o link que abre a conversa com a mensagem pronta e o número do
// Shoyu; o segredo vai no cookie (ver models/login-whatsapp.js).
//
// GET /api/v1/login/whatsapp: a página pergunta se a mensagem já chegou.
// 202 aguardando, 410 expirado, 200 entrou (com o cookie da sessão).
async function rotaDoLoginPeloWhatsapp(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (
    request.method === "POST" &&
    !limite.permitido("login:" + limite.ipDaRequisicao(request), 20, 60000)
  )
    return response
      .status(429)
      .json({ erro: "Muitas tentativas. Tente de novo em um minuto." });

  if (request.method === "POST") {
    if (!whatsapp.configurado()) {
      return response.status(503).json({
        erro: "O login pelo WhatsApp não está disponível agora.",
      });
    }

    const { cookie, ...login } = await loginWhatsapp.iniciar();
    response.setHeader("Set-Cookie", cookie);

    return response.status(201).json(login);
  }

  if (request.method === "GET") {
    const resultado = await loginWhatsapp.concluir(
      request.cookies?.[loginWhatsapp.NOME_DO_COOKIE],
    );

    if (resultado.estado === "aguardando") {
      return response.status(202).json({ estado: "aguardando" });
    }

    if (resultado.estado === "expirado") {
      response.setHeader("Set-Cookie", loginWhatsapp.cookieApagado());

      return response.status(410).json({ estado: "expirado" });
    }

    const conta = await usuario.entrarComTelefone(resultado.telefone);
    const { cookie } = await sessao.criar(conta.id);
    response.setHeader("Set-Cookie", [cookie, loginWhatsapp.cookieApagado()]);

    return response.status(200).json({ estado: "confirmado", usuario: conta });
  }

  response.setHeader("Allow", "GET, POST");

  return response.status(405).json({ erro: "Método não permitido." });
}

export default rotaDoLoginPeloWhatsapp;
