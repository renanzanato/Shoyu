import assinatura from "models/assinatura.js";
import sessao from "models/sessao.js";

// A Assinatura da empresa de quem entrou: o pagamento mensal, por cartão,
// no Stripe.
//
// GET  /api/v1/minha-empresa/assinatura
//   { plano: "gratuito" | "pago",
//     assinatura: null | { situacao, liberada, valida_ate } }
//   Pago é o de R$ 90 por mês, com a Assinatura em dia.
// POST /api/v1/minha-empresa/assinatura
//   { endereco } do checkout do Stripe, para onde o painel manda a pessoa.
//   Antes, o Shoyu confere que STRIPE_PRECO é R$ 90 por mês em BRL; se não
//   for, 503 e o detalhe no log.
//   O cartão é digitado lá e nunca passa pelo Shoyu. Quem já está em dia
//   recebe 409 e cuida da assinatura pelo portal
//   (/api/v1/minha-empresa/assinatura/portal).
//
// A situação só muda pelo webhook do Stripe (/api/v1/webhooks/stripe).

const METODOS = ["GET", "POST"];

async function rotaDaAssinatura(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para cuidar da assinatura." });
  }

  try {
    if (request.method === "POST") {
      return response
        .status(200)
        .json({ endereco: await assinatura.assinar(quem.id) });
    }

    return response.status(200).json(await assinatura.situacao(quem.id));
  } catch (erro) {
    if (erro instanceof assinatura.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de cuidar da assinatura.",
      });
    }

    if (erro instanceof assinatura.ErroDaAssinatura) {
      return response
        .status(erro.conflito ? 409 : 400)
        .json({ erro: erro.message });
    }

    // Chave ausente ou Stripe fora do ar: o detalhe fica no log.
    if (erro instanceof assinatura.ErroDoStripe) {
      console.error(erro.message);

      return response.status(503).json({
        erro: "O pagamento está fora do ar agora. Tente de novo mais tarde.",
      });
    }

    throw erro;
  }
}

export default rotaDaAssinatura;
