const crypto = require("node:crypto");
const database = require("../infra/database.js");
const cookies = require("../infra/cookies.js");
const whatsapp = require("../infra/whatsapp.js");

// Entrar pelo WhatsApp, sem digitar telefone nem código:
//
// 1. A página pede um login (iniciar): recebe um código curto e o
//    navegador guarda um segredo no cookie shoyu_login_whatsapp.
// 2. O botão abre o WhatsApp na conversa com o Shoyu, já com a mensagem
//    pronta. A pessoa só toca em enviar.
// 3. A Meta avisa o webhook (receberMensagens), que anota de que telefone
//    veio o código. O WhatsApp garante que o telefone é mesmo de quem mandou.
// 4. A página pergunta de tempos em tempos (concluir); quem tem o segredo
//    do cookie entra.
//
// Ver só o código na tela de alguém não basta para entrar na conta dele:
// quem manda o código entra com o próprio telefone, e só no navegador que
// pediu o login.
const NOME_DO_COOKIE = "shoyu_login_whatsapp";
const VALIDADE_EM_SEGUNDOS = 10 * 60;

// Sem vogais (o código nunca forma palavra, nem palavrão) e sem 0/O e 1/I,
// que se confundem. 28^6: cerca de 480 milhões de códigos.
const ALFABETO = "BCDFGHJKLMNPQRSTVWXZ23456789";
const TAMANHO = 6;
const CODIGO = new RegExp(
  `(?<![\\p{L}\\p{N}])[${ALFABETO}]{${TAMANHO}}(?![\\p{L}\\p{N}])`,
  "gu",
);

function hash(segredo) {
  return crypto.createHash("sha256").update(String(segredo)).digest("hex");
}

function gerarCodigo() {
  let codigo = "";

  for (let posicao = 0; posicao < TAMANHO; posicao++) {
    codigo += ALFABETO[crypto.randomInt(ALFABETO.length)];
  }

  return codigo;
}

function mensagemPronta(codigo) {
  return `Quero entrar no Shoyu. Código: ${codigo}`;
}

// Os códigos que aparecem numa mensagem, em maiúsculas. A pessoa pode ter
// apagado o resto do texto ou digitado em minúsculas.
function codigosNoTexto(texto) {
  return (
    String(texto ?? "")
      .toUpperCase()
      .match(CODIGO) ?? []
  );
}

function cookie(segredo) {
  return cookies.criar(NOME_DO_COOKIE, segredo, {
    segundos: VALIDADE_EM_SEGUNDOS,
  });
}

function cookieApagado() {
  return cookies.apagar(NOME_DO_COOKIE);
}

// Cria um login à espera do WhatsApp. Devolve o que a página mostra e o
// cookie com o segredo (que não vai no corpo da resposta).
async function iniciar() {
  // Arruma a casa: logins de ontem não servem para nada.
  await database.query(
    "DELETE FROM logins_whatsapp WHERE expira_em < now() - interval '1 day';",
  );

  const segredo = crypto.randomBytes(32).toString("base64url");

  // Repetir um código ainda guardado é raríssimo; se acontecer, sorteia outro.
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = gerarCodigo();
    const resultado = await database.query({
      text: `
        INSERT INTO logins_whatsapp (codigo, segredo_hash, expira_em)
        VALUES ($1, $2, now() + make_interval(secs => $3))
        ON CONFLICT (codigo) DO NOTHING
        RETURNING expira_em;
      `,
      values: [codigo, hash(segredo), VALIDADE_EM_SEGUNDOS],
    });

    if (resultado.rows[0]) {
      return {
        codigo,
        link: whatsapp.link(mensagemPronta(codigo)),
        numero: whatsapp.numeroFormatado(),
        expira_em: resultado.rows[0].expira_em,
        cookie: cookie(segredo),
      };
    }
  }

  throw new Error("Não foi possível sortear um código de login livre.");
}

// Anota o telefone no login daquele código, se ele ainda está valendo e
// ninguém mandou antes. Devolve se confirmou.
async function confirmar(codigo, telefone) {
  const resultado = await database.query({
    text: `
      UPDATE logins_whatsapp
      SET telefone = $2, confirmado_em = now()
      WHERE codigo = $1 AND confirmado_em IS NULL AND expira_em > now()
      RETURNING id;
    `,
    values: [codigo, telefone],
  });

  return resultado.rowCount > 0;
}

function enderecoDoShoyu() {
  return process.env.SHOYU_URL ? ` ${process.env.SHOYU_URL}` : "";
}

// Trata as mensagens que chegaram pelo webhook. Mensagem sem código é
// ignorada (não é tentativa de login).
async function receberMensagens(evento) {
  for (const { telefone, texto } of whatsapp.mensagensDeTexto(evento)) {
    const codigos = codigosNoTexto(texto);

    if (codigos.length === 0) continue;

    let entrou = false;

    for (const codigo of codigos) {
      if (await confirmar(codigo, telefone)) {
        entrou = true;
        break;
      }
    }

    await whatsapp.responder(
      telefone,
      entrou
        ? `Pronto, você entrou no Shoyu! Pode voltar para a página.${enderecoDoShoyu()}`
        : `Esse código não vale mais. Volte ao Shoyu e toque em "Continuar com WhatsApp" de novo.${enderecoDoShoyu()}`,
    );
  }
}

// O que a página recebe ao perguntar se o login já foi confirmado:
// - { estado: "confirmado", telefone }: pode entrar (só uma vez);
// - { estado: "aguardando" }: a mensagem ainda não chegou;
// - { estado: "expirado" }: venceu, já foi usado ou o segredo não confere.
async function concluir(segredo) {
  if (!segredo) return { estado: "expirado" };

  const usado = await database.query({
    text: `
      UPDATE logins_whatsapp
      SET usado_em = now()
      WHERE segredo_hash = $1
        AND confirmado_em IS NOT NULL
        AND usado_em IS NULL
        AND confirmado_em > now() - make_interval(secs => $2)
      RETURNING telefone;
    `,
    values: [hash(segredo), VALIDADE_EM_SEGUNDOS],
  });

  if (usado.rows[0]) {
    return { estado: "confirmado", telefone: usado.rows[0].telefone };
  }

  const esperando = await database.query({
    text: `
      SELECT 1 FROM logins_whatsapp
      WHERE segredo_hash = $1 AND confirmado_em IS NULL AND expira_em > now();
    `,
    values: [hash(segredo)],
  });

  return { estado: esperando.rowCount > 0 ? "aguardando" : "expirado" };
}

exports.NOME_DO_COOKIE = NOME_DO_COOKIE;
exports.gerarCodigo = gerarCodigo;
exports.mensagemPronta = mensagemPronta;
exports.codigosNoTexto = codigosNoTexto;
exports.iniciar = iniciar;
exports.receberMensagens = receberMensagens;
exports.concluir = concluir;
exports.cookieApagado = cookieApagado;
