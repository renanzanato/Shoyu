const { Readable } = require("node:stream");

// Chama uma rota de pages/api direto, sem servidor, e devolve o que ela
// respondeu: status, corpo (JSON), redirecionamento e os cookies gravados
// ({ nome: { valor, maxAge } }).
//
// `corpoBruto` (texto) vira o stream da requisição, para as rotas que leem o
// corpo sozinhas (bodyParser: false, como o webhook do WhatsApp).
async function chamar(
  rota,
  {
    metodo = "GET",
    query = {},
    cookies = {},
    headers = {},
    body,
    corpoBruto,
  } = {},
) {
  const resposta = {
    status: null,
    corpo: null,
    redirecionamento: null,
    texto: null,
    // O que a rota mandou com send, como veio (o PDF baixado é um Buffer).
    bruto: null,
    cabecalhos: {},
    cookies: {},
  };

  const response = {
    setHeader(nome, valor) {
      resposta.cabecalhos[nome.toLowerCase()] = valor;

      if (nome.toLowerCase() === "set-cookie") {
        for (const cookie of [].concat(valor)) {
          const [par, ...atributos] = cookie.split("; ");
          const [nomeDoCookie, ...resto] = par.split("=");
          const maxAge = atributos.find((atributo) =>
            atributo.startsWith("Max-Age="),
          );

          resposta.cookies[nomeDoCookie] = {
            valor: decodeURIComponent(resto.join("=")),
            maxAge: maxAge ? Number(maxAge.split("=")[1]) : null,
            texto: cookie,
          };
        }
      }

      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
    send(texto) {
      resposta.texto = String(texto);
      resposta.bruto = Buffer.isBuffer(texto) ? texto : null;
      return response;
    },
    end() {
      return response;
    },
    redirect(status, url) {
      resposta.status = status;
      resposta.redirecionamento = url;
      return response;
    },
  };

  const request =
    corpoBruto === undefined ? {} : Readable.from([Buffer.from(corpoBruto)]);

  Object.assign(request, {
    method: metodo,
    query,
    cookies,
    headers,
    body: body ?? null,
  });

  await rota(request, response);

  return resposta;
}

// Os cookies que o navegador mandaria na próxima requisição.
function cookiesDe(...respostas) {
  const cookies = {};

  for (const resposta of respostas) {
    for (const [nome, { valor, maxAge }] of Object.entries(resposta.cookies)) {
      if (maxAge === 0) delete cookies[nome];
      else cookies[nome] = valor;
    }
  }

  return cookies;
}

module.exports = { chamar, cookiesDe };
