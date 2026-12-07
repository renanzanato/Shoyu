const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  fetchNoProcesso,
  milissegundosDeIntercalacao,
  resolverNoRepositorio,
} = require("../../../../infra/scripts/coleta-no-processo.js");

const RAIZ = path.join(__dirname, "..", "..", "..", "..");

// Um handler no formato das rotas do Next (pages/api): lê request e responde
// por response.status().json().
function handlerQueResponde(status, corpo) {
  const chamadas = [];
  const handler = async (request, response) => {
    chamadas.push(request);
    response.setHeader("X-Teste", "1");
    return response.status(status).json(corpo);
  };
  handler.chamadas = chamadas;
  return handler;
}

describe("fetchNoProcesso", () => {
  test("chama o handler do caminho com a query e o Authorization", async () => {
    const cron = handlerQueResponde(200, {
      modo: "incremental",
      proximo: null,
    });
    const buscar = fetchNoProcesso({ "/api/v1/cron": cron });

    const resposta = await buscar(
      "http://coleta.local/api/v1/cron?modo=incremental&limite=5",
      { headers: { Authorization: "Bearer segredo" } },
    );

    expect(cron.chamadas).toHaveLength(1);
    expect(cron.chamadas[0]).toMatchObject({
      method: "GET",
      query: { modo: "incremental", limite: "5" },
      headers: { authorization: "Bearer segredo" },
    });
    expect(resposta.ok).toBe(true);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      modo: "incremental",
      proximo: null,
    });
  });

  test("status de erro do handler vira ok false, como no fetch", async () => {
    const buscar = fetchNoProcesso({
      "/api/v1/cron": handlerQueResponde(409, { erro: "Sem coleta anterior." }),
    });

    const resposta = await buscar("http://coleta.local/api/v1/cron?modo=x");

    expect(resposta.ok).toBe(false);
    expect(resposta.status).toBe(409);
  });

  test("caminho sem handler responde 404", async () => {
    const buscar = fetchNoProcesso({});

    const resposta = await buscar("http://coleta.local/api/v1/outro");

    expect(resposta.status).toBe(404);
  });

  test("handler que lança vira 500, para o agendador repetir", async () => {
    const buscar = fetchNoProcesso({
      "/api/v1/cron": async () => {
        throw new Error("o PNCP caiu");
      },
    });
    jest.spyOn(console, "error").mockImplementation(() => {});

    const resposta = await buscar("http://coleta.local/api/v1/cron");

    expect(resposta.status).toBe(500);
    jest.restoreAllMocks();
  });
});

describe("milissegundosDeIntercalacao", () => {
  test("sem a variável, o agendador fica com o padrão dele", () => {
    expect(milissegundosDeIntercalacao({})).toBeUndefined();
  });

  test("0 desliga e um número vira milissegundos", () => {
    expect(
      milissegundosDeIntercalacao({ INTERCALAR_A_CADA_MINUTOS: "0" }),
    ).toBe(0);
    expect(
      milissegundosDeIntercalacao({ INTERCALAR_A_CADA_MINUTOS: "60" }),
    ).toBe(60 * 60 * 1000);
    expect(
      milissegundosDeIntercalacao({ INTERCALAR_A_CADA_MINUTOS: "não" }),
    ).toBe(0);
  });
});

describe("resolverNoRepositorio", () => {
  test("models/, infra/ e pages/ resolvem a partir da raiz, como no Next", () => {
    expect(resolverNoRepositorio("models/coleta.js")).toBe(
      pathToFileURL(path.join(RAIZ, "models/coleta.js")).href,
    );
    expect(resolverNoRepositorio("infra/database.js")).toBe(
      pathToFileURL(path.join(RAIZ, "infra/database.js")).href,
    );
  });

  test("pacotes e caminhos relativos ficam com o Node", () => {
    expect(resolverNoRepositorio("pg")).toBeNull();
    expect(resolverNoRepositorio("./coleta.js")).toBeNull();
    expect(resolverNoRepositorio("node:crypto")).toBeNull();
  });
});
