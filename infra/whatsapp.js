const crypto = require("node:crypto");
const { montarAlertaWhatsApp } = require("../models/alerta-whatsapp");

// WhatsApp Business Platform (Cloud API, da Meta). Só a parte do WhatsApp:
// o link que abre a conversa, a conferência do webhook e a resposta. O
// login em si fica em models/login-whatsapp.js.
//
// O login sai de graça porque é a pessoa quem manda a mensagem para o
// Shoyu: a Meta cobra as mensagens que a empresa inicia (templates), não as
// que recebe, nem a resposta dentro de 24 horas. Ver docs/login.md.
//
// Variáveis:
// - WHATSAPP_NUMERO: o número do Shoyu, só dígitos com o país (5511...).
// - WHATSAPP_APP_SECRET: o "segredo do app" da Meta, que assina o webhook.
// - WHATSAPP_VERIFY_TOKEN: o texto que a Meta manda ao cadastrar o webhook.
// - WHATSAPP_TOKEN e WHATSAPP_PHONE_NUMBER_ID (opcionais): para responder
//   "pronto, pode voltar" na conversa. Sem eles o login funciona igual.
const VERSAO_DA_API = "v23.0";

const TEMPO_MAXIMO_DA_CHAMADA_MS = 10_000;

function configurado() {
  return Boolean(
    process.env.WHATSAPP_NUMERO && process.env.WHATSAPP_APP_SECRET,
  );
}

// https://wa.me/<número>?text=...: no celular abre o app, no computador o
// WhatsApp Web ou o aplicativo, já na conversa e com o texto escrito.
function link(texto) {
  return `https://wa.me/${process.env.WHATSAPP_NUMERO}?text=${encodeURIComponent(texto)}`;
}

// "5511900000000" vira "+55 11 90000-0000" (outros países, só com o +).
function numeroFormatado() {
  const numero = String(process.env.WHATSAPP_NUMERO ?? "");
  const brasileiro = numero.match(/^55(\d{2})(\d{4,5})(\d{4})$/);

  return brasileiro
    ? `+55 ${brasileiro[1]} ${brasileiro[2]}-${brasileiro[3]}`
    : `+${numero}`;
}

// A Meta assina o corpo cru com HMAC-SHA256 e o segredo do app, no
// cabeçalho X-Hub-Signature-256: "sha256=<hex>". Sem isso, qualquer um
// poderia chamar o webhook dizendo ser o telefone de outra pessoa.
function assinaturaValida(corpoBruto, assinatura) {
  if (typeof assinatura !== "string" || !assinatura.startsWith("sha256=")) {
    return false;
  }

  const esperada = crypto
    .createHmac("sha256", process.env.WHATSAPP_APP_SECRET ?? "")
    .update(corpoBruto)
    .digest();
  const recebida = Buffer.from(assinatura.slice("sha256=".length), "hex");

  return (
    recebida.length === esperada.length &&
    crypto.timingSafeEqual(recebida, esperada)
  );
}

// As mensagens de texto de um evento do webhook: [{ telefone, texto }],
// com o telefone em E.164. Avisos de entrega e mídia ficam de fora.
function mensagensDeTexto(evento) {
  const mensagens = [];

  for (const entrada of [].concat(evento?.entry ?? [])) {
    for (const mudanca of [].concat(entrada?.changes ?? [])) {
      for (const mensagem of [].concat(mudanca?.value?.messages ?? [])) {
        if (mensagem?.type !== "text") continue;
        if (!/^[1-9]\d{7,14}$/.test(String(mensagem.from))) continue;

        mensagens.push({
          telefone: `+${mensagem.from}`,
          texto: String(mensagem.text?.body ?? ""),
        });
      }
    }
  }

  return mensagens;
}

// Responde na conversa que a pessoa abriu. Grátis dentro de 24 horas da
// mensagem dela. Opcional e sem derrubar nada se falhar.
async function responder(telefone, texto) {
  const token = process.env.WHATSAPP_TOKEN;
  const idDoNumero = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !idDoNumero) return;

  try {
    const resposta = await fetch(
      `https://graph.facebook.com/${VERSAO_DA_API}/${idDoNumero}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: telefone.replace("+", ""),
          type: "text",
          text: { body: texto },
        }),
        signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
      },
    );

    if (!resposta.ok) {
      console.error(
        `WhatsApp: a resposta não foi enviada (${resposta.status}).`,
        await resposta.text().catch(() => ""),
      );
    }
  } catch (erro) {
    console.error("WhatsApp: a resposta não foi enviada.", erro.message);
  }
}

exports.configurado = configurado;
exports.link = link;
exports.numeroFormatado = numeroFormatado;
exports.assinaturaValida = assinaturaValida;
exports.mensagensDeTexto = mensagensDeTexto;
exports.responder = responder;
