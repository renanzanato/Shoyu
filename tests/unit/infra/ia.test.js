const ia = require("../../../infra/ia.js");

const CHAVE = "chave-de-teste";
const MODELO = "modelo-de-teste";

beforeEach(() => {
  process.env.GEMINI_API_KEY = CHAVE;
  process.env.IA_MODELO = MODELO;
});

afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.IA_MODELO;
  jest.restoreAllMocks();
});

// Simula a API do Gemini: `resposta` é o texto que o modelo devolve (200),
// um número (aquele status) ou um Error (a rede falhou).
function simularGemini(resposta, { retryAfter } = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return {
        ok: false,
        status: resposta,
        headers: new Headers(retryAfter ? { "retry-after": retryAfter } : {}),
        json: async () => ({
          error: { code: "rate_limit_exceeded", message: "Too many requests" },
        }),
      };
    }

    // Formato da Interactions API: o texto fica no passo model_output.
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({
        id: "interacao-1",
        status: "completed",
        steps: [
          { type: "user_input", content: [{ type: "text", text: "..." }] },
          { type: "model_output", content: [{ type: "text", text: resposta }] },
        ],
      }),
    };
  });
}

const PEDIDO = {
  instrucoes: "Resuma.",
  entrada: { objeto: "Luvas" },
  esquema: { type: "object", properties: { o_que_compra: { type: "string" } } },
};

describe("configurada", () => {
  test("precisa da chave e do modelo", () => {
    expect(ia.configurada()).toBe(true);

    delete process.env.IA_MODELO;
    expect(ia.configurada()).toBe(false);

    process.env.IA_MODELO = MODELO;
    delete process.env.GEMINI_API_KEY;
    expect(ia.configurada()).toBe(false);
  });

  test("sem configuração, gerarJson lança antes de chamar", async () => {
    delete process.env.GEMINI_API_KEY;
    const fetchSimulado = simularGemini("{}");

    await expect(ia.gerarJson(PEDIDO)).rejects.toBeInstanceOf(
      ia.ErroIaNaoConfigurada,
    );
    expect(fetchSimulado).not.toHaveBeenCalled();
  });
});

describe("gerarJson", () => {
  test("chama o modelo da variável de ambiente, com a chave no cabeçalho", async () => {
    const fetchSimulado = simularGemini('{"o_que_compra":"Luvas"}');

    await ia.gerarJson(PEDIDO);

    const [url, opcoes] = fetchSimulado.mock.calls[0];

    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    );
    expect(url).not.toContain(CHAVE);
    expect(opcoes.method).toBe("POST");
    expect(opcoes.headers["x-goog-api-key"]).toBe(CHAVE);
    expect(opcoes.headers["Api-Revision"]).toBe("2026-05-20");

    const corpo = JSON.parse(opcoes.body);

    expect(corpo.model).toBe(MODELO);
    expect(corpo.system_instruction).toBe("Resuma.");
    expect(JSON.parse(corpo.input)).toEqual({ objeto: "Luvas" });
    expect(corpo.response_format).toEqual({
      type: "text",
      mime_type: "application/json",
      schema: PEDIDO.esquema,
    });
    // Não guarda a interação no Google.
    expect(corpo.store).toBe(false);
  });

  test("devolve o JSON da resposta e o modelo", async () => {
    simularGemini('{"o_que_compra":"Luvas"}');

    expect(await ia.gerarJson(PEDIDO)).toEqual({
      dados: { o_que_compra: "Luvas" },
      modelo: MODELO,
    });
  });

  test("resposta que não é JSON volta com dados null, sem lançar", async () => {
    simularGemini("Claro! Aqui está o resumo: luvas.");

    expect(await ia.gerarJson(PEDIDO)).toEqual({ dados: null, modelo: MODELO });
  });

  test.each([
    [{ status: "completed", steps: [] }],
    [{ status: "failed", steps: [] }],
    [{}],
  ])(
    "resposta sem texto do modelo (%p) volta com dados null",
    async (corpo) => {
      jest.spyOn(global, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => corpo,
      });

      expect((await ia.gerarJson(PEDIDO)).dados).toBeNull();
    },
  );

  test("429 lança ErroLimiteDaIa com o tempo do Retry-After", async () => {
    simularGemini(429, { retryAfter: "34" });

    const erro = await ia.gerarJson(PEDIDO).catch((e) => e);

    expect(erro).toBeInstanceOf(ia.ErroLimiteDaIa);
    expect(erro.segundosParaTentarDeNovo).toBe(34);
  });

  test("429 sem o tempo: segundosParaTentarDeNovo null", async () => {
    simularGemini(429);

    const erro = await ia.gerarJson(PEDIDO).catch((e) => e);

    expect(erro).toBeInstanceOf(ia.ErroLimiteDaIa);
    expect(erro.segundosParaTentarDeNovo).toBeNull();
  });

  test.each([[500], [503], [400]])(
    "%p lança ErroIaIndisponivel com o status",
    async (status) => {
      simularGemini(status);

      const erro = await ia.gerarJson(PEDIDO).catch((e) => e);

      expect(erro).toBeInstanceOf(ia.ErroIaIndisponivel);
      expect(erro.status).toBe(status);
    },
  );

  test("rede fora lança ErroIaIndisponivel", async () => {
    simularGemini(new TypeError("fetch failed"));

    await expect(ia.gerarJson(PEDIDO)).rejects.toBeInstanceOf(
      ia.ErroIaIndisponivel,
    );
  });

  test("desiste da chamada que passa de 30 segundos", async () => {
    const limite = new AbortController().signal;
    const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
    const fetchSimulado = simularGemini("{}");

    await ia.gerarJson(PEDIDO);

    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(fetchSimulado.mock.calls[0][1].signal).toBe(limite);
  });

  test("o pedido pode dar mais tempo (documento longo)", async () => {
    const timeout = jest
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(new AbortController().signal);
    simularGemini("{}");

    await ia.gerarJson({ ...PEDIDO, tempoMaximoMs: 180_000 });

    expect(timeout).toHaveBeenCalledWith(180_000);
  });
});
