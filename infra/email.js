// O e-mail que o Shoyu manda (hoje, só os avisos de models/avisos.js), pela
// API do Resend (https://resend.com/docs/api-reference/emails/send-email).
//
// Configuração, no .env.development:
// - RESEND_API_KEY: a chave da API.
// - EMAIL_REMETENTE: quem envia, num domínio verificado no Resend
//   ("Shoyu <avisos@exemplo.com.br>").
// - SHOYU_URL: o endereço público do Shoyu, para o link do e-mail.
//
// Sem alguma delas, não sai e-mail: o aviso fica só no painel.

const URL_DO_RESEND = "https://api.resend.com/emails";
const TEMPO_MAXIMO_MS = 15_000;

function configurado() {
  return Boolean(
    process.env.RESEND_API_KEY &&
    process.env.EMAIL_REMETENTE &&
    process.env.SHOYU_URL,
  );
}

// Manda um e-mail de texto. `chave` evita o envio duplicado quando a mesma
// mensagem é tentada de novo (Idempotency-Key do Resend). Lança se o
// provedor recusar.
async function enviar({ para, assunto, texto, chave }, { fetch } = {}) {
  const resposta = await (fetch ?? globalThis.fetch)(URL_DO_RESEND, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "content-type": "application/json",
      "idempotency-key": chave,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_REMETENTE,
      to: [para],
      subject: assunto,
      text: texto,
    }),
    signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
  });

  if (!resposta.ok) {
    const erro = new Error(
      `O provedor de e-mail respondeu ${resposta.status}.`,
    );
    erro.status = resposta.status;
    throw erro;
  }
}

exports.configurado = configurado;
exports.enviar = enviar;
