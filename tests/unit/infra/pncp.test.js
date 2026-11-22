const pncp = require("../../../infra/pncp.js");

const filtro = {
  dataFinal: "20261130",
  pagina: 1,
  tamanhoPagina: 10,
};

afterEach(() => {
  jest.restoreAllMocks();
});

test("monta a URL de propostas abertas", async () => {
  const fetchSimulado = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ data: [] }),
  });

  await pncp.buscarPropostasAbertas(filtro);

  expect(fetchSimulado).toHaveBeenCalledWith(
    "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=20261130&pagina=1&tamanhoPagina=10",
    expect.anything(),
  );
});

test("desiste da chamada que passa de 30 segundos", async () => {
  // Sem isso, um PNCP travado segura a chamada por até 5 minutos (o limite
  // do fetch do Node), e o lote da coleta estoura o tempo da requisição.
  const limite = new AbortController().signal;
  const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
  const fetchSimulado = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    json: async () => ({ data: [] }),
  });

  await pncp.buscarPropostasAbertas(filtro);

  expect(timeout).toHaveBeenCalledWith(30_000);
  expect(fetchSimulado.mock.calls[0][1]).toEqual({ signal: limite });
});

test("devolve o corpo da resposta quando há editais", async () => {
  const corpo = { data: [{ numeroControlePNCP: "123" }], totalRegistros: 1 };

  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => corpo,
  });

  const resultado = await pncp.buscarPropostasAbertas(filtro);

  expect(resultado).toEqual(corpo);
});

test("status 204 devolve lista vazia", async () => {
  const json = jest.fn();

  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    status: 204,
    json,
  });

  const resultado = await pncp.buscarPropostasAbertas(filtro);

  expect(resultado).toEqual({ data: [] });
  expect(json).not.toHaveBeenCalled();
});

test("busca uma compra pela API de consulta", async () => {
  const corpo = { numeroControlePNCP: "1-1-1/2026", situacaoCompraId: 1 };

  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => corpo,
  });

  const resultado = await pncp.buscarCompra({
    cnpj: "11111111000111",
    ano: 2026,
    sequencial: 1,
  });

  expect(resultado).toEqual(corpo);
  expect(fetch).toHaveBeenCalledWith(
    "https://pncp.gov.br/api/consulta/v1/orgaos/11111111000111/compras/2026/1",
    expect.anything(),
  );
});

test("compra inexistente no PNCP devolve null", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: false,
    status: 404,
  });

  const resultado = await pncp.buscarCompra({
    cnpj: "11111111000111",
    ano: 2026,
    sequencial: 999,
  });

  expect(resultado).toBeNull();
});

test("o erro leva o status, para quem chama saber que foi um 429", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 429 });

  await expect(pncp.buscarPropostasAbertas(filtro)).rejects.toMatchObject({
    status: 429,
  });
});

test("resposta de erro lança Error com o status", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: false,
    status: 500,
  });

  await expect(pncp.buscarPropostasAbertas(filtro)).rejects.toThrow(
    "PNCP respondeu com status 500",
  );
});

describe("buscarAtualizadas", () => {
  const janela = {
    dataInicial: "20261116",
    dataFinal: "20261117",
    modalidade: 6,
    pagina: 2,
    tamanhoPagina: 50,
  };

  test("pede as contratações atualizadas na janela, de uma modalidade", async () => {
    const fetchSimulado = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: [], totalRegistros: 0 }),
    });

    await pncp.buscarAtualizadas(janela);

    expect(fetchSimulado.mock.calls[0][0]).toBe(
      "https://pncp.gov.br/api/consulta/v1/contratacoes/atualizacao?dataInicial=20261116&dataFinal=20261117&codigoModalidadeContratacao=6&pagina=2&tamanhoPagina=50",
    );
    expect(fetchSimulado.mock.calls[0][1]).toEqual({
      signal: expect.any(AbortSignal),
    });
  });

  test("devolve o corpo da resposta", async () => {
    const corpo = { data: [{ numeroControlePNCP: "1" }], totalRegistros: 1 };

    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => corpo,
    });

    await expect(pncp.buscarAtualizadas(janela)).resolves.toEqual(corpo);
  });

  test("204 (nada atualizado) devolve lista vazia, com total zero", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, status: 204 });

    await expect(pncp.buscarAtualizadas(janela)).resolves.toEqual({
      data: [],
      totalRegistros: 0,
      totalPaginas: 0,
    });
  });

  test("erro leva o status", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({ ok: false, status: 429 });

    await expect(pncp.buscarAtualizadas(janela)).rejects.toMatchObject({
      status: 429,
    });
  });
});
