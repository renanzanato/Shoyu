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
    "https://www.pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=20261130&pagina=1&tamanhoPagina=10",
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
    "https://www.pncp.gov.br/api/consulta/v1/orgaos/11111111000111/compras/2026/1",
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

  await expect(
    pncp.buscarPropostasAbertas(filtro, { esperar: async () => {} }),
  ).rejects.toMatchObject({
    status: 429,
  });
});

test("resposta de erro lança Error com o status", async () => {
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: false,
    status: 500,
  });

  await expect(
    pncp.buscarPropostasAbertas(filtro, { esperar: async () => {} }),
  ).rejects.toThrow("PNCP respondeu com status 500");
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
      "https://www.pncp.gov.br/api/consulta/v1/contratacoes/atualizacao?dataInicial=20261116&dataFinal=20261117&codigoModalidadeContratacao=6&pagina=2&tamanhoPagina=50",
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

    const cliente = pncp.criarCliente({ esperar: async () => {} });

    await expect(cliente.buscarAtualizadas(janela)).rejects.toMatchObject({
      status: 429,
    });
  });
});

describe("criarCliente", () => {
  function criarRelogio() {
    let instante = 10_000;
    const esperas = [];

    return {
      agora: () => instante,
      avancar: (ms) => {
        instante += ms;
      },
      esperar: async (ms) => {
        esperas.push(ms);
        instante += ms;
      },
      esperas,
    };
  }

  test("consulta contratos/atas atualizados, contratos do órgão (120 s) e atas da compra, contabilizando medidas", async () => {
    const relogio = criarRelogio();
    const limite = new AbortController().signal;
    const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
    const fetchSimulado = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ numeroControlePNCP: "c1" }],
          totalPaginas: 1,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 204,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ numeroControlePNCP: "c2" }],
          totalPaginas: 1,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ numeroControlePNCP: "a1" }],
      });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
    });

    expect(
      await cliente.buscarContratosAtualizados({
        dataInicial: "20261120",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ).toEqual({ data: [{ numeroControlePNCP: "c1" }], totalPaginas: 1 });

    expect(
      await cliente.buscarAtasAtualizadas({
        dataInicial: "20261120",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ).toEqual({ data: [], totalPaginas: 0 });

    expect(
      await cliente.buscarContratosDoOrgao({
        cnpj: "00000000000191",
        dataInicial: "20260101",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ).toEqual({ data: [{ numeroControlePNCP: "c2" }], totalPaginas: 1 });

    expect(
      await cliente.buscarAtasDaCompra({
        cnpj: "00000000000191",
        ano: 2026,
        sequencial: 42,
      }),
    ).toEqual([{ numeroControlePNCP: "a1" }]);

    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([
      30_000, 30_000, 120_000, 30_000,
    ]);
    expect(fetchSimulado).toHaveBeenCalledTimes(4);
    expect(cliente.medidas()).toEqual({
      chamadas: 4,
      recusas_429: 0,
      tempos_esgotados: 0,
    });
  });

  test("repete falhas transitórias (5xx, rede e timeout) com espera exponencial e contabiliza métricas", async () => {
    const relogio = criarRelogio();
    const erroTimeout = Object.assign(
      new Error("The operation was aborted due to timeout"),
      { name: "TimeoutError" },
    );
    const fetchSimulado = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockRejectedValueOnce(erroTimeout)
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [{ numeroControlePNCP: "ok" }] }),
      });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
    });

    const resultado = await cliente.buscarPropostasAbertas(filtro);

    expect(resultado).toEqual({ data: [{ numeroControlePNCP: "ok" }] });
    expect(fetchSimulado).toHaveBeenCalledTimes(4);
    expect(relogio.esperas).toEqual([1000, 2000, 4000]);
    expect(cliente.medidas()).toEqual({
      chamadas: 4,
      recusas_429: 0,
      tempos_esgotados: 1,
    });
  });

  test("falha persistente lança o erro da última tentativa após esgotar as repetições", async () => {
    const relogio = criarRelogio();
    const fetchSimulado = jest
      .spyOn(global, "fetch")
      .mockResolvedValue({ ok: false, status: 504 });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
    });

    await expect(cliente.buscarPropostasAbertas(filtro)).rejects.toMatchObject({
      status: 504,
    });
    expect(fetchSimulado).toHaveBeenCalledTimes(4);
    expect(relogio.esperas).toEqual([1000, 2000, 4000]);
    expect(cliente.medidas()).toEqual({
      chamadas: 4,
      recusas_429: 0,
      tempos_esgotados: 0,
    });
  });

  test.each([400, 404, 422])(
    "não repete erro de cliente HTTP %i",
    async (status) => {
      const relogio = criarRelogio();
      const fetchSimulado = jest
        .spyOn(global, "fetch")
        .mockResolvedValue({ ok: false, status });

      const cliente = pncp.criarCliente({
        agora: relogio.agora,
        esperar: relogio.esperar,
        pausaMs: 0,
      });

      await expect(
        cliente.buscarPropostasAbertas(filtro),
      ).rejects.toMatchObject({ status });
      expect(fetchSimulado).toHaveBeenCalledTimes(1);
      expect(relogio.esperas).toEqual([]);
      expect(cliente.medidas()).toEqual({
        chamadas: 1,
        recusas_429: 0,
        tempos_esgotados: 0,
      });
    },
  );

  test("em detalhes paginados, repete apenas a página que falhou sem refazer a primeira", async () => {
    const relogio = criarRelogio();
    const paginaCheia = Array.from({ length: 500 }, (_, i) => ({
      numeroItem: i + 1,
    }));
    const fetchSimulado = jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => paginaCheia,
      })
      .mockResolvedValueOnce({ ok: false, status: 502 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ numeroItem: 501 }],
      });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
    });

    const itens = await cliente.buscarItens({
      cnpj: "11111111000111",
      ano: 2026,
      sequencial: 7,
    });

    expect(itens).toHaveLength(501);
    expect(fetchSimulado.mock.calls.map(([url]) => url)).toEqual([
      "https://www.pncp.gov.br/api/pncp/v1/orgaos/11111111000111/compras/2026/7/itens?pagina=1&tamanhoPagina=500",
      "https://www.pncp.gov.br/api/pncp/v1/orgaos/11111111000111/compras/2026/7/itens?pagina=2&tamanhoPagina=500",
      "https://www.pncp.gov.br/api/pncp/v1/orgaos/11111111000111/compras/2026/7/itens?pagina=2&tamanhoPagina=500",
    ]);
    expect(relogio.esperas).toEqual([1000]);
  });

  test("429 aplica resfriamento dedicado (10s, 20s, 40s), respeita Retry-After maior e contabiliza recusas_429", async () => {
    const relogio = criarRelogio();
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "Retry-After": "25" }),
      })
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [{ numeroControlePNCP: "ok" }] }),
      });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
    });

    const resultado = await cliente.buscarPropostasAbertas(filtro);

    expect(resultado).toEqual({ data: [{ numeroControlePNCP: "ok" }] });
    // 10s padrão; 25s (Retry-After > 20s); 40s padrão.
    expect(relogio.esperas).toEqual([10_000, 25_000, 40_000]);
    expect(cliente.medidas()).toEqual({
      chamadas: 4,
      recusas_429: 3,
      tempos_esgotados: 0,
    });
  });

  test("429 resfria a base afetada para chamadas seguintes, mas não bloqueia a outra base do PNCP", async () => {
    const relogio = criarRelogio();
    const chamadas = [];
    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      chamadas.push({ url, instante: relogio.agora() });

      if (url.includes("/api/consulta/v1") && chamadas.length === 1) {
        return { ok: false, status: 429 };
      }

      return {
        ok: true,
        status: 200,
        json: async () => (url.includes("/api/pncp/v1") ? [] : { data: [] }),
      };
    });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      repeticoes: 0,
      pausaMs: 0,
      bases: {
        consulta: { pausaMaximaMs: 0 },
        contratacoes: { pausaMaximaMs: 0 },
      },
    });

    // Consulta recebe 429 e falha (repeticoes: 0), mas registra resfriamento até t = 20_000.
    await expect(cliente.buscarPropostasAbertas(filtro)).rejects.toMatchObject({
      status: 429,
    });
    expect(cliente.ritmo().consulta.resfriamentoAte).toBe(20_000);
    expect(cliente.ritmo().contratacoes.resfriamentoAte).toBe(0);

    // A base de contratações (/api/pncp/v1) dispara no mesmo instante, sem esperar.
    await cliente.buscarItens({
      cnpj: "11111111000111",
      ano: 2026,
      sequencial: 1,
    });
    expect(chamadas[1].instante).toBe(10_000);
    expect(relogio.esperas).toEqual([]);

    // Nova chamada na base de consulta espera o restante do resfriamento (10_000 ms).
    await cliente.buscarPropostasAbertas(filtro);
    expect(relogio.esperas).toEqual([10_000]);
    expect(chamadas[2].instante).toBe(20_000);
  });

  test("429 não duplica a espera quando a função esperar injetada apenas registra o tempo sem avançar agora", async () => {
    const esperas = [];
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [] }),
      });

    const cliente = pncp.criarCliente({
      agora: () => 1000,
      esperar: async (ms) => esperas.push(ms),
      pausaMs: 0,
    });

    await cliente.buscarPropostasAbertas(filtro);

    expect(esperas).toEqual([10_000]);
  });

  test("ritmo adaptativo acelera após respostas rápidas consecutivas e reduz a pausa entre chamadas", async () => {
    const relogio = criarRelogio();
    jest.spyOn(global, "fetch").mockImplementation(async () => {
      relogio.avancar(200);
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 400,
    });

    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 1,
      pausaMs: 400,
    });

    // 3 respostas rápidas (200ms <= 1000ms) -> acelera para a 4ª chamada.
    await cliente.buscarPropostasAbertas(filtro);
    await cliente.buscarPropostasAbertas(filtro);
    await cliente.buscarPropostasAbertas(filtro);

    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 2,
      pausaMs: 300,
    });

    // 4ª chamada usa a pausa menor recém-ajustada.
    await cliente.buscarPropostasAbertas(filtro);

    expect(relogio.esperas).toEqual([400, 400, 300]);
  });

  test("ritmo adaptativo desacelera quando a latência do PNCP fica alta", async () => {
    const relogio = criarRelogio();
    let latencia = 200;
    jest.spyOn(global, "fetch").mockImplementation(async () => {
      relogio.avancar(latencia);
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 400,
      bases: { consulta: { concorrenciaInicial: 3 } },
    });

    latencia = 3_500;
    await cliente.buscarPropostasAbertas(filtro);

    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 2,
      pausaMs: 600,
    });

    // Próxima chamada já respeita a pausa maior (600 ms).
    latencia = 1_500; // moderada: mantém estável
    await cliente.buscarPropostasAbertas(filtro);

    expect(relogio.esperas).toEqual([600]);
    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 2,
      pausaMs: 600,
    });
  });

  test("5xx, timeout e 429 derrubam concorrência e aumentam a pausa só na base afetada", async () => {
    const relogio = criarRelogio();
    jest
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [] }),
      })
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [] }),
      });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      bases: {
        consulta: {
          concorrenciaInicial: 4,
          concorrenciaMaxima: 4,
          pausaInicialMs: 400,
        },
        contratacoes: { concorrenciaInicial: 3, pausaInicialMs: 200 },
      },
    });

    // 503 derruba concorrência pela metade (4 -> 2) e aumenta a pausa (400 -> 650).
    await cliente.buscarPropostasAbertas(filtro);
    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 2,
      pausaMs: 650,
    });
    expect(cliente.ritmo().contratacoes).toMatchObject({
      concorrencia: 3,
      pausaMs: 200,
    });

    // 429 derruba concorrência para 1 imediatamente e dobra a pausa (650 -> 1300).
    await cliente.buscarPropostasAbertas(filtro);
    expect(cliente.ritmo().consulta).toMatchObject({
      concorrencia: 1,
      pausaMs: 1300,
    });
    // A base de contratações permanece intocada.
    expect(cliente.ritmo().contratacoes).toMatchObject({
      concorrencia: 3,
      pausaMs: 200,
      resfriamentoAte: 0,
    });
  });

  test("respeita a concorrência adaptativa por base e permite paralelismo independente entre consulta e contratações", async () => {
    const relogio = criarRelogio();
    let emVooContratacoes = 0;
    let picoContratacoes = 0;
    let consultaRodouDuranteContratacoes = false;
    const pendentes = [];

    jest.spyOn(global, "fetch").mockImplementation((url) => {
      if (url.includes("/api/consulta/v1")) {
        if (emVooContratacoes > 0) consultaRodouDuranteContratacoes = true;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ data: [] }),
        });
      }

      emVooContratacoes++;
      picoContratacoes = Math.max(picoContratacoes, emVooContratacoes);

      return new Promise((resolver) => {
        pendentes.push(() => {
          emVooContratacoes--;
          resolver({ ok: true, status: 200, json: async () => [] });
        });
      });
    });

    const cliente = pncp.criarCliente({
      agora: relogio.agora,
      esperar: relogio.esperar,
      pausaMs: 0,
      bases: {
        contratacoes: {
          concorrenciaInicial: 2,
          concorrenciaMaxima: 3,
          sucessosParaAcelerar: 2,
        },
      },
    });

    const contratacao = (sequencial) => ({
      cnpj: "11111111000111",
      ano: 2026,
      sequencial,
    });

    const promessas = [1, 2, 3, 4, 5].map((seq) =>
      cliente.buscarItens(contratacao(seq)),
    );

    // Deixa a microtask queue agendar as primeiras chamadas.
    await new Promise(setImmediate);
    expect(emVooContratacoes).toBe(2);
    expect(picoContratacoes).toBe(2);

    // Enquanto contratações está cheia (2/2), consulta executa em paralelo sem bloquear.
    await cliente.buscarPropostasAbertas(filtro);
    expect(consultaRodouDuranteContratacoes).toBe(true);

    // Conclui as 2 primeiras (rápidas) -> concorrência de contratações sobe para 3!
    pendentes.shift()();
    pendentes.shift()();
    await new Promise(setImmediate);

    expect(cliente.ritmo().contratacoes.concorrencia).toBe(3);
    expect(emVooContratacoes).toBe(3);
    expect(picoContratacoes).toBe(3);

    while (pendentes.length > 0) pendentes.shift()();
    await Promise.all(promessas);
  });

  test("chamada simultânea que aguardava pausa respeita novo resfriamento de 429 antes de acionar o fetch", async () => {
    let instante = 1_000;
    const timers = [];
    const chamadas = [];

    const esperar = (ms) =>
      new Promise((resolver) => {
        timers.push({ ate: instante + ms, resolver });
      });

    const avancarAteProximoTimer = () => {
      timers.sort((a, b) => a.ate - b.ate);
      const proximo = timers.shift();
      instante = proximo.ate;
      proximo.resolver();
    };

    jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      chamadas.push({ url, instante });

      if (chamadas.length === 1) {
        instante += 50;
        return { ok: false, status: 429 };
      }

      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    });

    const cliente = pncp.criarCliente({
      agora: () => instante,
      esperar,
      repeticoes: 0,
      pausaMs: 200,
      bases: { consulta: { concorrenciaInicial: 2, concorrenciaMaxima: 2 } },
    });

    const primeira = cliente.buscarPropostasAbertas(filtro).catch((e) => e);
    const segunda = cliente.buscarPropostasAbertas({ ...filtro, pagina: 2 });

    await new Promise(setImmediate);
    // Primeira recebeu 429 em t=1050 (resfriamento até 11_050); segunda está
    // aguardando a pausa inicial (até 1200).
    expect((await primeira).status).toBe(429);
    expect(timers).toHaveLength(1);
    expect(timers[0].ate).toBe(1_200);

    // Quando a pausa inicial termina em 1_200, a segunda vê resfriamentoAte=11_050
    // e volta a esperar até 11_050 antes de chamar o fetch.
    avancarAteProximoTimer();
    await new Promise(setImmediate);
    expect(chamadas).toHaveLength(1);
    expect(timers).toHaveLength(1);
    expect(timers[0].ate).toBe(11_050);

    avancarAteProximoTimer();
    await segunda;
    expect(chamadas).toHaveLength(2);
    expect(chamadas[1].instante).toBe(11_050);
  });
});
