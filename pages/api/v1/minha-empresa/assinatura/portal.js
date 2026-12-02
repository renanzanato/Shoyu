import assinatura from "models/assinatura.js";
import sessao from "models/sessao.js";

// O portal do Stripe da empresa de quem entrou: trocar o cartão, ver as
// faturas e cancelar a assinatura.
//
// POST /api/v1/minha-empresa/assinatura/portal
//   { endereco } do portal. Sem assinatura ainda, 400.

async function rotaDoPortal(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para cuidar da assinatura." });
  }

  try {
    return response
      .status(200)
      .json({ endereco: await assinatura.abrirPortal(quem.id) });
  } catch (erro) {
    if (erro instanceof assinatura.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de cuidar da assinatura.",
      });
    }

    if (erro instanceof assinatura.ErroDaAssinatura) {
      return response.status(400).json({ erro: erro.message });
    }

    if (erro instanceof assinatura.ErroDoStripe) {
      console.error(erro.message);

      return response.status(503).json({
        erro: "O pagamento está fora do ar agora. Tente de novo mais tarde.",
      });
    }

    throw erro;
  }
}

export default rotaDoPortal;
