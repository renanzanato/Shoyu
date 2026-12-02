import stripe from "infra/stripe.js";
import assinatura from "models/assinatura.js";

// Webhook do Stripe. Cadastrado no painel do Stripe com o endereço
// <SHOYU_URL>/api/v1/webhooks/stripe e os eventos checkout.session.completed,
// customer.subscription.created, customer.subscription.updated,
// customer.subscription.deleted e invoice.paid. O segredo do endpoint vai
// em STRIPE_WEBHOOK_SECRET. Ver docs/pagamento.md.
//
// É a única porta por onde a Assinatura muda.

// O corpo cru é preciso para conferir a assinatura do Stripe.
export const config = { api: { bodyParser: false } };

async function lerCorpo(request) {
  const pedacos = [];

  for await (const pedaco of request) pedacos.push(Buffer.from(pedaco));

  return Buffer.concat(pedacos);
}

async function webhookDoStripe(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).end();
  }

  const corpo = await lerCorpo(request);

  if (!stripe.assinaturaValida(corpo, request.headers["stripe-signature"])) {
    return response.status(401).end();
  }

  let evento;

  try {
    evento = JSON.parse(corpo.toString("utf8"));
  } catch {
    return response.status(400).end();
  }

  await assinatura.receberEvento(evento);

  // Qualquer coisa diferente de 2xx faz o Stripe mandar o evento de novo.
  return response.status(200).end();
}

export default webhookDoStripe;
