const ia = require("../../../infra/ia.js");

const CHAVE = "chave-de-teste";
const MODELO = "modelo-de-teste";

beforeEach(() => {
  process.env.IA_PROVEDOR = "anthropic";
  process.env.ANTHROPIC_API_KEY = CHAVE;
  process.env.IA_MODELO = MODELO;
});

afterEach(() => {
  delete process.env.IA_PROVEDOR;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.IA_MODELO;
  jest.restoreAllMocks();
});

function respostaJson(status, corpo, cabecalhos = {}) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json", ...cabecalhos },
  });
}

// Simula a Messages API: `texto` é o que o modelo responde. Um número vira
// aquele status de erro; um Error faz a rede falhar.
function simularClaude(texto, { stopReason = "end_turn", retryAfter } = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    if (texto instanceof Error) throw texto;

    if (typeof texto === "number") {
      return respostaJson(
        texto,
        {
          type: "error",
          error: { type: "rate_limit_error", message: "Too many requests" },
        },
        retryAfter ? { "retry-after": retryAfter } : {},
      );
    }

    return respostaJson(200, {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: MODELO,
      content: [{ type: "text", text: texto }],
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    });
  });
}

const PEDIDO = {
  instrucoes: "Resuma.",
  entrada: { objeto: "Luvas" },
  esquema: { type: "object", properties: { o_que_compra: { type: "string" } } },
};

describe("configurada", () => {
  test("precisa da chave da Anthropic e do modelo", () => {
    expect(ia.configurada()).toBe(true);

    delete process.env.IA_MODELO;
    expect(ia.configurada()).toBe(false);

    process.env.IA_MODELO = MODELO;
    delete process.env.ANTHROPIC_API_KEY;
    expect(ia.configurada()).toBe(false);
  });

  test("provedor desconhecido não conta como configurada", () => {
    process.env.IA_PROVEDOR = "outro";

    expect(ia.configurada()).toBe(false);
  });
});

describe("gerarJson com a Anthropic", () => {
  test("chama a Messages API com o modelo do ambiente e saída em JSON Schema", async () => {
    const fetchSimulado = simularClaude('{"o_que_compra":"Luvas"}');

    await ia.gerarJson(PEDIDO);

    const [url, opcoes] = fetchSimulado.mock.calls[0];
    const corpo = JSON.parse(opcoes.body);

    expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
    // O SDK põe a chave no cabeçalho de autenticação; o nome dele é do SDK.
    const cabecalhos = new Headers(opcoes.headers);

    expect([
      cabecalhos.get("x-api-key"),
      cabecalhos.get("authorization"),
    ]).toContainEqual(expect.stringContaining(CHAVE));
    expect(corpo.model).toBe(MODELO);
    expect(corpo.system).toBe("Resuma.");
    expect(corpo.messages).toEqual([
      { role: "user", content: JSON.stringify({ objeto: "Luvas" }) },
    ]);
    expect(corpo.output_config).toEqual({
      effort: "low",
      format: { type: "json_schema", schema: PEDIDO.esquema },
    });
  });

  test("devolve o JSON da resposta e o modelo", async () => {
    simularClaude('{"o_que_compra":"Luvas"}');

    expect(await ia.gerarJson(PEDIDO)).toEqual({
      dados: { o_que_compra: "Luvas" },
      modelo: MODELO,
    });
  });

  test.each([["refusal"], ["max_tokens"]])(
    "resposta cortada (%p) volta com dados null",
    async (stopReason) => {
      simularClaude('{"o_que_compra":"Lu', { stopReason });

      expect(await ia.gerarJson(PEDIDO)).toEqual({
        dados: null,
        modelo: MODELO,
      });
    },
  );

  test("texto que não é JSON volta com dados null", async () => {
    simularClaude("Claro! Aqui está.");

    expect((await ia.gerarJson(PEDIDO)).dados).toBeNull();
  });

  test("429 lança ErroLimiteDaIa com o Retry-After, sem repetir sozinho", async () => {
    const fetchSimulado = simularClaude(429, { retryAfter: "20" });

    const erro = await ia.gerarJson(PEDIDO).catch((e) => e);

    expect(erro).toBeInstanceOf(ia.ErroLimiteDaIa);
    expect(erro.segundosParaTentarDeNovo).toBe(20);
    // As repetições ficam com models/resumo.js, que espera cada vez mais.
    expect(fetchSimulado).toHaveBeenCalledTimes(1);
  });

  test.each([[500], [529], [400]])(
    "%p lança ErroIaIndisponivel com o status",
    async (status) => {
      simularClaude(status);

      const erro = await ia.gerarJson(PEDIDO).catch((e) => e);

      expect(erro).toBeInstanceOf(ia.ErroIaIndisponivel);
      expect(erro.status).toBe(status);
    },
  );

  test("rede fora lança ErroIaIndisponivel", async () => {
    simularClaude(new TypeError("fetch failed"));

    await expect(ia.gerarJson(PEDIDO)).rejects.toBeInstanceOf(
      ia.ErroIaIndisponivel,
    );
  });
});
