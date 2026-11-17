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
