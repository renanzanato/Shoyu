const cnpj = require("../../../infra/cnpj.js");

// Respostas reais da BrasilAPI, iguais às da Minha Receita (ver
// docs/fonte-de-cnpj.md).
const ativa = require("../../fixtures/brasilapi/ativa-26546841000192.json");
const baixada = require("../../fixtures/brasilapi/baixada-67112284000189.json");
const mei = require("../../fixtures/brasilapi/mei-27960132000111.json");

const MINHA_RECEITA = "https://minhareceita.org/";
const BRASILAPI = "https://brasilapi.com.br/api/cnpj/v1/";

// Simula as duas fontes: `respostas` diz o que cada uma responde. Um objeto
// vira resposta 200 com ele; um número vira resposta com aquele status; um
// Error faz o fetch falhar (rede fora, tempo esgotado).
function simularFontes({ minhaReceita, brasilApi, retryAfter = null }) {
  return jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const resposta = url.startsWith(MINHA_RECEITA) ? minhaReceita : brasilApi;

    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return {
        ok: false,
        status: resposta,
        headers: new Headers(retryAfter ? { "retry-after": retryAfter } : {}),
        json: async () => ({ message: `erro ${resposta}` }),
      };
    }

    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => resposta,
    };
  });
}

function urlsChamadas(fetchSimulado) {
  return fetchSimulado.mock.calls.map(([url]) => url);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("buscarEmpresa", () => {
  test("devolve os dados brutos da fonte, sem converter", async () => {
    simularFontes({ minhaReceita: ativa });

    const dados = await cnpj.buscarEmpresa("26546841000192");

    expect(dados).toEqual(ativa);
  });

  test("empresa baixada volta normalmente, sem lançar erro", async () => {
    simularFontes({ minhaReceita: baixada });

    const dados = await cnpj.buscarEmpresa("67112284000189");

    expect(dados.descricao_situacao_cadastral).toBe("BAIXADA");
  });

  test("chama a Minha Receita com o CNPJ que recebeu", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("26546841000192");

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}26546841000192`,
    ]);
  });

  test("não deixa o CNPJ mudar o endereço chamado", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("../outra?x=1");

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}..%2Foutra%3Fx%3D1`,
    ]);
  });

  test("CNPJ que a fonte recusa (400) é inválido", async () => {
    simularFontes({ minhaReceita: 400 });

    const erro = await cnpj.buscarEmpresa("11222333000181").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroCnpjInvalido);
    expect(erro.message).toBe(
      "CNPJ 11222333000181 inválido: a Receita Federal não aceitou.",
    );
  });
});

describe("CNPJ inexistente", () => {
  test("404 lança ErroCnpjNaoEncontrado", async () => {
    simularFontes({ minhaReceita: 404 });

    const erro = await cnpj.buscarEmpresa("11222333000181").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro.name).toBe("ErroCnpjNaoEncontrado");
    expect(erro.message).toBe(
      "CNPJ 11222333000181 não encontrado na Receita Federal.",
    );
    expect(erro.cnpj).toBe("11222333000181");
  });

  test("404 não tenta a BrasilAPI: a base das duas é a mesma", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: 404 });

    await cnpj.buscarEmpresa("11222333000181").catch(() => {});

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}11222333000181`,
    ]);
  });
});

describe("limite de uso", () => {
  test("429 na Minha Receita usa a BrasilAPI", async () => {
    const fetchSimulado = simularFontes({
      minhaReceita: 429,
      brasilApi: ativa,
    });

    const dados = await cnpj.buscarEmpresa("26546841000192");

    expect(dados.razao_social).toBe("REI ASSISTENCIA LTDA");
    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}26546841000192`,
      `${BRASILAPI}26546841000192`,
    ]);
  });

  test("429 nas duas lança ErroLimiteDeUso", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 429, retryAfter: "60" });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroLimiteDeUso);
    expect(erro).not.toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro.name).toBe("ErroLimiteDeUso");
    expect(erro.message).toBe(
      "Limite de consultas de CNPJ estourado. Tente de novo em 60 segundos.",
    );
    expect(erro.segundosParaTentarDeNovo).toBe(60);
  });

  test("sem Retry-After a mensagem não promete prazo", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 429 });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro.message).toBe(
      "Limite de consultas de CNPJ estourado. Tente de novo mais tarde.",
    );
    expect(erro.segundosParaTentarDeNovo).toBeNull();
  });

  test("429 em uma e fora do ar na outra ainda é limite de uso", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 503 });

    await expect(cnpj.buscarEmpresa("26546841000192")).rejects.toBeInstanceOf(
      cnpj.ErroLimiteDeUso,
    );
  });
});

describe("fonte fora do ar", () => {
  test("503 na Minha Receita usa a BrasilAPI", async () => {
    simularFontes({ minhaReceita: 503, brasilApi: mei });

    const dados = await cnpj.buscarEmpresa("27960132000111");

    expect(dados.cnpj).toBe("27960132000111");
  });

  test("falha de rede na Minha Receita usa a BrasilAPI", async () => {
    simularFontes({
      minhaReceita: new TypeError("fetch failed"),
      brasilApi: baixada,
    });

    const dados = await cnpj.buscarEmpresa("67112284000189");

    expect(dados.situacao_cadastral).toBe(8);
  });

  test("404 na BrasilAPI depois da Minha Receita fora do ar é inexistente", async () => {
    simularFontes({ minhaReceita: 503, brasilApi: 404 });

    await expect(cnpj.buscarEmpresa("11222333000181")).rejects.toBeInstanceOf(
      cnpj.ErroCnpjNaoEncontrado,
    );
  });

  test("as duas fora do ar lançam erro com o status, sem disfarçar de outro", async () => {
    simularFontes({ minhaReceita: 502, brasilApi: 503 });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroFonteIndisponivel);
    expect(erro.name).toBe("ErroFonteIndisponivel");
    expect(erro).not.toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro).not.toBeInstanceOf(cnpj.ErroLimiteDeUso);
    expect(erro.message).toBe(
      "Consulta de CNPJ indisponível: Minha Receita respondeu 502, BrasilAPI respondeu 503.",
    );
    expect(erro.status).toBe(503);
  });

  test("as duas sem resposta lançam ErroFonteIndisponivel sem status", async () => {
    simularFontes({
      minhaReceita: new TypeError("fetch failed"),
      brasilApi: new TypeError("fetch failed"),
    });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroFonteIndisponivel);
    expect(erro.status).toBeNull();
  });

  test("desiste da chamada que passa de 10 segundos", async () => {
    const limite = new AbortController().signal;
    const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("26546841000192");

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetchSimulado.mock.calls[0][1]).toEqual({ signal: limite });
  });
});
