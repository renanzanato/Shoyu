// Chamada à IA que resume os editais. Sem regra de negócio: o que pedir e
// como conferir a resposta fica em models/resumo.js.
//
// O provedor vem de IA_PROVEDOR ("anthropic" ou "gemini", o padrão) e o
// nome do modelo de IA_MODELO; nenhum dos dois fica fixo no código. A chave
// é ANTHROPIC_API_KEY ou GEMINI_API_KEY. Só mande dados públicos: no plano
// gratuito do Gemini o Google pode usar o conteúdo para treinar modelos.
const Anthropic = require("@anthropic-ai/sdk").default;

const URL_DO_GEMINI =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

// Versão da Interactions API do Gemini que este código segue.
const REVISAO_DO_GEMINI = "2026-05-20";

const TEMPO_MAXIMO_DA_CHAMADA_MS = 30_000;

// Teto da resposta da Anthropic. O resumo é curto, mas o raciocínio do
// modelo também conta aqui: um teto baixo cortaria a resposta no meio.
const MAX_TOKENS_DA_ANTHROPIC = 16_000;

class ErroIaNaoConfigurada extends Error {
  constructor() {
    super(
      "IA não configurada: defina IA_PROVEDOR, IA_MODELO e a chave do provedor.",
    );
    this.name = "ErroIaNaoConfigurada";
  }
}

// A API recusou por excesso de pedidos (429). segundosParaTentarDeNovo vem
// do Retry-After, ou null se a API não disse.
class ErroLimiteDaIa extends Error {
  constructor(segundosParaTentarDeNovo) {
    super("Limite de uso da IA atingido.");
    this.name = "ErroLimiteDaIa";
    this.segundosParaTentarDeNovo = segundosParaTentarDeNovo;
  }
}

// A IA não respondeu ou respondeu com erro. `status` é o HTTP, ou null.
class ErroIaIndisponivel extends Error {
  constructor(mensagem, status = null) {
    super(mensagem);
    this.name = "ErroIaIndisponivel";
    this.status = status;
  }
}

const CHAVES = {
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};

function provedor() {
  return process.env.IA_PROVEDOR || "gemini";
}

function modelo() {
  return process.env.IA_MODELO;
}

function configurada() {
  const chave = CHAVES[provedor()];

  return Boolean(chave && process.env[chave] && modelo());
}

function segundosDoRetryAfter(cabecalhos) {
  const valor = cabecalhos?.get("retry-after");
  const segundos = Number(valor);

  return valor && Number.isInteger(segundos) ? segundos : null;
}

function lerJson(texto) {
  if (texto === null) return null;

  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

// Gemini, pela Interactions API: o texto fica no passo model_output.
async function pedirAoGemini({
  instrucoes,
  entrada,
  esquema,
  tempoMaximoMs = TEMPO_MAXIMO_DA_CHAMADA_MS,
}) {
  let resposta;

  try {
    resposta = await fetch(URL_DO_GEMINI, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
        "Api-Revision": REVISAO_DO_GEMINI,
      },
      body: JSON.stringify({
        model: modelo(),
        system_instruction: instrucoes,
        input: JSON.stringify(entrada),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: esquema,
        },
        store: false,
      }),
      signal: AbortSignal.timeout(tempoMaximoMs),
    });
  } catch (erro) {
    throw new ErroIaIndisponivel(`A IA não respondeu (${erro.message}).`);
  }

  if (resposta.status === 429) {
    throw new ErroLimiteDaIa(segundosDoRetryAfter(resposta.headers));
  }

  if (!resposta.ok) {
    throw new ErroIaIndisponivel(
      `A IA respondeu ${resposta.status}.`,
      resposta.status,
    );
  }

  const corpo = await resposta.json().catch(() => null);
  const saida = (corpo?.steps ?? []).find(
    (passo) => passo.type === "model_output",
  );
  const partes = (saida?.content ?? [])
    .filter((parte) => parte.type === "text")
    .map((parte) => parte.text);

  return partes.length > 0 ? partes.join("") : null;
}

// Anthropic, pela Messages API com saída em JSON Schema. Esforço baixo:
// resumir um edital é tarefa simples.
async function pedirAAnthropic({
  instrucoes,
  entrada,
  esquema,
  tempoMaximoMs = TEMPO_MAXIMO_DA_CHAMADA_MS,
}) {
  const cliente = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    timeout: tempoMaximoMs,
    // As repetições ficam com models/resumo.js, que espera cada vez mais.
    maxRetries: 0,
    // Pelo fetch global, para os testes poderem simular a API.
    fetch: (...argumentos) => globalThis.fetch(...argumentos),
  });

  let resposta;

  try {
    resposta = await cliente.messages.create({
      model: modelo(),
      max_tokens: MAX_TOKENS_DA_ANTHROPIC,
      system: instrucoes,
      messages: [{ role: "user", content: JSON.stringify(entrada) }],
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: esquema },
      },
    });
  } catch (erro) {
    if (erro instanceof Anthropic.RateLimitError) {
      throw new ErroLimiteDaIa(segundosDoRetryAfter(erro.headers));
    }

    if (erro instanceof Anthropic.APIConnectionError) {
      throw new ErroIaIndisponivel(`A IA não respondeu (${erro.message}).`);
    }

    if (erro instanceof Anthropic.APIError) {
      throw new ErroIaIndisponivel(
        `A IA respondeu ${erro.status}.`,
        erro.status ?? null,
      );
    }

    throw erro;
  }

  // Recusa ou resposta cortada pelo teto: o JSON pode estar incompleto.
  if (resposta.stop_reason !== "end_turn") return null;

  const texto = resposta.content
    .filter((bloco) => bloco.type === "text")
    .map((bloco) => bloco.text)
    .join("");

  return texto === "" ? null : texto;
}

const PEDIR = {
  anthropic: pedirAAnthropic,
  gemini: pedirAoGemini,
};

// Pede ao modelo uma resposta em JSON no formato de `esquema` (JSON Schema).
// `entrada` vai como JSON. `tempoMaximoMs` (opcional, padrão 30 s) é quanto
// esperar a resposta: ler um edital inteiro leva mais que um resumo. Devolve { dados, modelo }: dados é o objeto da
// resposta, ou null se ela não veio em JSON. Lança ErroIaNaoConfigurada,
// ErroLimiteDaIa ou ErroIaIndisponivel.
async function gerarJson(pedido) {
  if (!configurada()) throw new ErroIaNaoConfigurada();

  const texto = await PEDIR[provedor()](pedido);

  return { dados: lerJson(texto), modelo: modelo() };
}

exports.configurada = configurada;
exports.modelo = modelo;
exports.gerarJson = gerarJson;
exports.ErroIaNaoConfigurada = ErroIaNaoConfigurada;
exports.ErroLimiteDaIa = ErroLimiteDaIa;
exports.ErroIaIndisponivel = ErroIaIndisponivel;
