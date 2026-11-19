import whatsapp from "infra/whatsapp.js";
import loginWhatsapp from "models/login-whatsapp.js";

// Webhook do WhatsApp Business Platform (Meta). Cadastrado no app da Meta
// com o endereço <SHOYU_URL>/api/v1/webhooks/whatsapp, o campo "messages" e
// o WHATSAPP_VERIFY_TOKEN. Ver docs/login.md.
//
// GET: a Meta confere o endereço ao cadastrar.
// POST: chegou mensagem. Por enquanto só os códigos de login.

// O corpo cru é preciso para conferir a assinatura da Meta.
export const config = { api: { bodyParser: false } };

async function lerCorpo(request) {
  const pedacos = [];

  for await (const pedaco of request) pedacos.push(Buffer.from(pedaco));

  return Buffer.concat(pedacos);
}

async function webhookDoWhatsapp(request, response) {
  if (request.method === "GET") {
    const token = process.env.WHATSAPP_VERIFY_TOKEN;

    if (
      request.query["hub.mode"] === "subscribe" &&
      token &&
      request.query["hub.verify_token"] === token
    ) {
      return response.status(200).send(String(request.query["hub.challenge"]));
    }

    return response.status(403).end();
  }

  if (request.method !== "POST") {
    response.setHeader("Allow", "GET, POST");

    return response.status(405).end();
  }

  const corpo = await lerCorpo(request);

  if (
    !whatsapp.configurado() ||
    !whatsapp.assinaturaValida(corpo, request.headers["x-hub-signature-256"])
  ) {
    return response.status(401).end();
  }

  let evento;

  try {
    evento = JSON.parse(corpo.toString("utf8"));
  } catch {
    return response.status(400).end();
  }

  await loginWhatsapp.receberMensagens(evento);

  // Qualquer coisa diferente de 200 faz a Meta mandar o evento de novo.
  return response.status(200).end();
}

export default webhookDoWhatsapp;
