const pncp = require("../../../infra/pncp.js");

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
const itensDoPregao = require("../../fixtures/pncp/itens-13937149000143-2024-2078.json");
const arquivosDaDispensa = require("../../fixtures/pncp/arquivos-46634044000174-2024-166.json");

const pregao = { cnpj: "13937149000143", ano: 2024, sequencial: 2078 };
const dispensa = { cnpj: "46634044000174", ano: 2024, sequencial: 166 };

const URL_DO_PREGAO =
  "https://www.pncp.gov.br/api/pncp/v1/orgaos/13937149000143/compras/2024/2078";
const URL_DA_DISPENSA =
  "https://www.pncp.gov.br/api/pncp/v1/orgaos/46634044000174/compras/2024/166";

// Simula o PNCP: cada item de `paginas` responde uma chamada. Uma lista vira
// resposta 200 com ela; um número vira resposta sem corpo com aquele status.
// Se a fila acabar, repete o último item (para falhas persistentes nas repetições).
function simularPncp(paginas) {
  const fila = [...paginas];
  let ultimo;

  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    const pagina = fila.length > 0 ? fila.shift() : ultimo;
    ultimo = pagina;

    if (typeof pagina === "number") {
      return {
        ok: pagina < 400,
        status: pagina,
        json: async () => {
          throw new Error("resposta sem corpo");
        },
      };
    }

    return { ok: true, status: 200, json: async () => pagina };
  });
}

function semEspera() {
  return { esperar: async () => {}, pausaMs: 0 };
}

function urlsChamadas(fetchSimulado) {
  return fetchSimulado.mock.calls.map(([url]) => url);
}

// Lista com `tamanho` itens, repetindo os da fixture.
function paginaDeItens(tamanho) {
  return Array.from({ length: tamanho }, (_, indice) => ({
    ...itensDoPregao[indice % itensDoPregao.length],
    numeroItem: indice + 1,
  }));
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each([
  {
    funcao: "buscarItens",
    contratacao: pregao,
    url: `${URL_DO_PREGAO}/itens`,
    fixture: itensDoPregao,
  },
  {
    funcao: "buscarArquivos",
    contratacao: dispensa,
    url: `${URL_DA_DISPENSA}/arquivos`,
    fixture: arquivosDaDispensa,
  },
])("$funcao", ({ funcao, contratacao, url, fixture }) => {
  test("monta a URL da contratação pedindo 500 por página", async () => {
    const fetchSimulado = simularPncp([fixture]);

    await pncp[funcao](contratacao);

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${url}?pagina=1&tamanhoPagina=500`,
    ]);
  });

  test("devolve a lista como o PNCP mandou", async () => {
    simularPncp([fixture]);

    expect(await pncp[funcao](contratacao)).toEqual(fixture);
  });

  test("status 204 devolve lista vazia", async () => {
    simularPncp([204]);

    expect(await pncp[funcao](contratacao)).toEqual([]);
  });

  test("resposta de erro lança Error com o status", async () => {
    simularPncp([500]);

    await expect(pncp[funcao](contratacao, semEspera())).rejects.toThrow(
      "PNCP respondeu com status 500",
    );
  });

  test("contratação que não existe (404) lança Error", async () => {
    simularPncp([404]);

    await expect(pncp[funcao](contratacao, semEspera())).rejects.toThrow(
      "PNCP respondeu com status 404",
    );
  });

  test("página cheia: busca a seguinte e junta tudo", async () => {
    const fetchSimulado = simularPncp([
      paginaDeItens(500),
      paginaDeItens(500),
      paginaDeItens(3),
    ]);

    const resultado = await pncp[funcao](contratacao, semEspera());

    expect(resultado).toHaveLength(1003);
    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${url}?pagina=1&tamanhoPagina=500`,
      `${url}?pagina=2&tamanhoPagina=500`,
      `${url}?pagina=3&tamanhoPagina=500`,
    ]);
  });

  test.each([
    ["lista vazia", []],
    ["204", 204],
  ])(
    "exatamente 500 registros: para quando a página seguinte vem %s",
    async (_, paginaSeguinte) => {
      const fetchSimulado = simularPncp([paginaDeItens(500), paginaSeguinte]);

      const resultado = await pncp[funcao](contratacao, semEspera());

      expect(resultado).toHaveLength(500);
      expect(fetchSimulado).toHaveBeenCalledTimes(2);
    },
  );

  test("erro em uma página seguinte lança Error em vez de devolver só o começo", async () => {
    simularPncp([paginaDeItens(500), 500]);

    await expect(pncp[funcao](contratacao, semEspera())).rejects.toThrow(
      "PNCP respondeu com status 500",
    );
  });
});

test("o erro de itens e arquivos leva o status (429)", async () => {
  simularPncp([429]);

  await expect(pncp.buscarItens(pregao, semEspera())).rejects.toMatchObject({
    status: 429,
  });
  await expect(pncp.buscarArquivos(pregao, semEspera())).rejects.toMatchObject({
    status: 429,
  });
});

test("itens e arquivos desistem da chamada que passa de 30 segundos", async () => {
  const limite = new AbortController().signal;
  const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
  const fetchSimulado = simularPncp([204, 204]);

  await pncp.buscarItens(pregao);
  await pncp.buscarArquivos(pregao);

  expect(timeout).toHaveBeenCalledWith(30_000);
  for (const [, opcoes] of fetchSimulado.mock.calls) {
    expect(opcoes).toEqual({ signal: limite });
  }
});

test("as fixtures têm os campos que o resto do sistema vai usar", () => {
  expect(itensDoPregao[0]).toMatchObject({
    numeroItem: expect.any(Number),
    descricao: expect.any(String),
    quantidade: expect.any(Number),
    valorUnitarioEstimado: expect.any(Number),
    valorTotal: expect.any(Number),
    unidadeMedida: expect.any(String),
    materialOuServico: "M",
  });
  expect(arquivosDaDispensa[0]).toMatchObject({
    sequencialDocumento: expect.any(Number),
    titulo: expect.any(String),
    tipoDocumentoNome: expect.any(String),
    url: expect.stringContaining("https://www.pncp.gov.br/"),
  });
});
