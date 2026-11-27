const pncp = require("../../../infra/pncp.js");
const coleta = require("../../../models/coleta.js");

// Simula o PNCP na fronteira do fetch com `totalPaginas` páginas de 1 edital
// cada. As páginas em `falhas` dão erro 500 o número de vezes indicado antes
// de responder.
function simularPncp({ totalPaginas, falhas = {} }) {
  const falhasRestantes = { ...falhas };

  return jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const pagina = Number(new URL(url).searchParams.get("pagina"));

    if (falhasRestantes[pagina] > 0) {
      falhasRestantes[pagina]--;
      return { ok: false, status: 500 };
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ numeroControlePNCP: `edital-da-pagina-${pagina}` }],
        totalPaginas,
        numeroPagina: pagina,
      }),
    };
  });
}

function paginasPedidas(fetchSimulado) {
  return fetchSimulado.mock.calls.map(([url]) =>
    Number(new URL(url).searchParams.get("pagina")),
  );
}

// Coleta sem esperar de verdade, anotando as esperas e os editais recebidos.
async function coletar(opcoes = {}) {
  const esperas = [];
  const editais = [];
  let tempo = 0;

  const resumo = await coleta.coletarPropostasAbertas({
    dataFinal: "20261130",
    agora: () => tempo,
    esperar: async (ms) => {
      esperas.push(ms);
      tempo += ms;
    },
    aoReceberPagina: async (itens) => {
      editais.push(...itens.map((item) => item.numeroControlePNCP));
    },
    ...opcoes,
  });

  return { resumo, esperas, editais };
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("busca até a última página informada em totalPaginas", async () => {
  const busca = simularPncp({ totalPaginas: 3 });

  const { resumo, editais } = await coletar();

  expect(paginasPedidas(busca)).toEqual([1, 2, 3]);
  expect(editais).toEqual([
    "edital-da-pagina-1",
    "edital-da-pagina-2",
    "edital-da-pagina-3",
  ]);
  expect(resumo).toEqual({
    totalPaginas: 3,
    paginasColetadas: 3,
    totalEditais: 3,
    paginasComErro: [],
    interrompida: false,
    proximaPagina: null,
  });
});

test("pede 50 editais por página por padrão e repassa o filtro", async () => {
  const busca = simularPncp({ totalPaginas: 1 });

  await coletar();

  expect(busca).toHaveBeenCalledWith(
    "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=20261130&pagina=1&tamanhoPagina=50",
    expect.anything(),
  );
});

test("sem editais (204 do PNCP): faz uma chamada só", async () => {
  const busca = jest
    .spyOn(global, "fetch")
    .mockResolvedValue({ ok: true, status: 204 });

  const { resumo, editais } = await coletar();

  expect(busca).toHaveBeenCalledTimes(1);
  expect(editais).toEqual([]);
  expect(resumo).toMatchObject({ totalPaginas: 0, paginasColetadas: 1 });
});

test("faz a pausa configurada entre as páginas, mas não depois da última", async () => {
  simularPncp({ totalPaginas: 3 });

  const { esperas } = await coletar({ pausaMs: 250 });

  expect(esperas).toEqual([250, 250]);
});

test("repete a página que falhou, com espera crescente e desaceleração adaptativa", async () => {
  const busca = simularPncp({ totalPaginas: 2, falhas: { 1: 3 } });

  const { resumo, esperas, editais } = await coletar({
    pausaMs: 250,
    esperaInicialMs: 1000,
  });

  // 1 chamada + 3 repetições da página 1, depois a página 2 com pausa adaptada.
  expect(paginasPedidas(busca)).toEqual([1, 1, 1, 1, 2]);
  expect(esperas.slice(0, 3)).toEqual([1000, 2000, 4000]);
  expect(esperas).toHaveLength(4);
  expect(esperas[3]).toBeGreaterThan(250);
  expect(editais).toEqual(["edital-da-pagina-1", "edital-da-pagina-2"]);
  expect(resumo.paginasComErro).toEqual([]);
});

test("PNCP limitando as chamadas (429): aplica resfriamento dedicado antes de repetir", async () => {
  let recusas = 2;
  const busca = jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const pagina = Number(new URL(url).searchParams.get("pagina"));

    if (pagina === 1 && recusas-- > 0) {
      return { ok: false, status: 429 };
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [], totalPaginas: 2 }),
    };
  });

  const { resumo, esperas } = await coletar({ pausaMs: 250 });

  expect(paginasPedidas(busca)).toEqual([1, 1, 1, 2]);
  expect(esperas.slice(0, 2)).toEqual([10_000, 20_000]);
  expect(esperas).toHaveLength(3);
  expect(esperas[2]).toBeGreaterThan(250);
  expect(resumo.paginasComErro).toEqual([]);
});

test("conta as chamadas ao PNCP, as recusas (429) e os tempos esgotados no cliente", async () => {
  const falhas = {
    1: { ok: false, status: 429 },
    2: Object.assign(new Error("The operation was aborted due to timeout"), {
      name: "TimeoutError",
    }),
  };

  jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const pagina = Number(new URL(url).searchParams.get("pagina"));
    const falha = falhas[pagina];

    if (falha) {
      delete falhas[pagina];
      if (falha instanceof Error) throw falha;
      return falha;
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [], totalPaginas: 3 }),
    };
  });

  const cliente = pncp.criarCliente({ esperar: async () => {}, pausaMs: 0 });

  await coletar({ cliente });

  // 3 páginas, 2 delas repetidas uma vez.
  expect(cliente.medidas()).toEqual({
    chamadas: 5,
    recusas_429: 1,
    tempos_esgotados: 1,
  });
});

test("página que falha nas 3 repetições é pulada e a coleta continua", async () => {
  const busca = simularPncp({ totalPaginas: 3, falhas: { 2: 99 } });

  const { resumo, editais } = await coletar();

  expect(paginasPedidas(busca)).toEqual([1, 2, 2, 2, 2, 3]);
  expect(editais).toEqual(["edital-da-pagina-1", "edital-da-pagina-3"]);
  expect(resumo).toEqual({
    totalPaginas: 3,
    paginasColetadas: 2,
    totalEditais: 2,
    paginasComErro: [
      {
        pagina: 2,
        erro: expect.stringContaining("PNCP respondeu com status 500"),
      },
    ],
    interrompida: false,
    proximaPagina: null,
  });
});

test("a primeira página falhar não impede de coletar as outras", async () => {
  simularPncp({ totalPaginas: 3, falhas: { 1: 99 } });

  const { resumo, editais } = await coletar();

  expect(editais).toEqual(["edital-da-pagina-2", "edital-da-pagina-3"]);
  expect(resumo.paginasComErro.map((falha) => falha.pagina)).toEqual([1]);
});

test("erro ao tratar a página (aoReceberPagina) conta como erro só daquela página", async () => {
  const busca = simularPncp({ totalPaginas: 3 });

  const { resumo } = await coletar({
    aoReceberPagina: async (itens, pagina) => {
      if (pagina === 2) throw new Error("banco fora do ar");
    },
  });

  // Não adianta buscar de novo no PNCP: o erro não foi dele.
  expect(paginasPedidas(busca)).toEqual([1, 2, 3]);
  expect(resumo.paginasColetadas).toBe(2);
  expect(resumo.paginasComErro).toEqual([
    { pagina: 2, erro: "banco fora do ar" },
  ]);
});

test("para depois de várias páginas seguidas com erro (PNCP fora do ar)", async () => {
  const busca = jest
    .spyOn(global, "fetch")
    .mockRejectedValue(new Error("fetch failed"));

  const { resumo } = await coletar({ maximoDeFalhasSeguidas: 2 });

  // 2 páginas, cada uma com 1 chamada + 3 repetições.
  expect(paginasPedidas(busca)).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
  expect(resumo).toMatchObject({
    totalPaginas: null,
    paginasColetadas: 0,
    interrompida: true,
    proximaPagina: null,
  });
  expect(resumo.paginasComErro.map((falha) => falha.pagina)).toEqual([1, 2]);
});

test("limiteDePaginas corta a coleta antes do totalPaginas", async () => {
  const busca = simularPncp({ totalPaginas: 500 });

  const { resumo } = await coletar({ limiteDePaginas: 2 });

  expect(paginasPedidas(busca)).toEqual([1, 2]);
  expect(resumo).toMatchObject({
    totalPaginas: 500,
    paginasColetadas: 2,
    // Ainda há páginas: quem chamou pode continuar daqui.
    proximaPagina: 3,
  });
});

test("paginaInicial continua a coleta de onde a anterior parou", async () => {
  const busca = simularPncp({ totalPaginas: 10 });

  const { resumo } = await coletar({ paginaInicial: 3, limiteDePaginas: 4 });

  expect(paginasPedidas(busca)).toEqual([3, 4, 5, 6]);
  expect(resumo).toMatchObject({ paginasColetadas: 4, proximaPagina: 7 });
});

test("o lote que chega à última página não tem próxima página", async () => {
  const busca = simularPncp({ totalPaginas: 5 });

  const { resumo } = await coletar({ paginaInicial: 4, limiteDePaginas: 10 });

  expect(paginasPedidas(busca)).toEqual([4, 5]);
  expect(resumo.proximaPagina).toBeNull();
});

test("lote em que nenhuma página respondeu ainda tem próxima página", async () => {
  simularPncp({ totalPaginas: 10, falhas: { 1: 99, 2: 99 } });

  const { resumo } = await coletar({ limiteDePaginas: 2 });

  // Sem totalPaginas não dá para saber se acabou: segue para a próxima.
  expect(resumo).toMatchObject({
    totalPaginas: null,
    interrompida: false,
    proximaPagina: 3,
  });
});

// Relógio de mentira: cada página tratada faz o tempo andar `msPorPagina`.
function relogioQueAndaPorPagina(msPorPagina) {
  let agora = 0;

  return {
    agora: () => agora,
    aoReceberPagina: async () => {
      agora += msPorPagina;
    },
  };
}

test("tempoMaximoMs: passado o tempo do lote, não começa outra página", async () => {
  const busca = simularPncp({ totalPaginas: 500 });
  const relogio = relogioQueAndaPorPagina(1000);

  const { resumo } = await coletar({ ...relogio, tempoMaximoMs: 2500 });

  // Depois da 3ª página já se passaram 3s, mais que os 2,5s do lote.
  expect(paginasPedidas(busca)).toEqual([1, 2, 3]);
  expect(resumo).toMatchObject({ paginasColetadas: 3, proximaPagina: 4 });
});

test("tempoMaximoMs: o lote coleta pelo menos uma página", async () => {
  const busca = simularPncp({ totalPaginas: 500 });

  const { resumo } = await coletar({
    ...relogioQueAndaPorPagina(1000),
    tempoMaximoMs: 0,
  });

  expect(paginasPedidas(busca)).toEqual([1]);
  expect(resumo.proximaPagina).toBe(2);
});

test("tempoMaximoMs: o tempo acabar na última página não deixa próxima página", async () => {
  simularPncp({ totalPaginas: 2 });

  const { resumo } = await coletar({
    ...relogioQueAndaPorPagina(1000),
    tempoMaximoMs: 2000,
  });

  expect(resumo.proximaPagina).toBeNull();
});

test("por padrão o lote para de pegar páginas depois de 2 minutos", async () => {
  // Uma requisição HTTP que demora mais de 5 minutos é cortada pelo fetch do
  // Node (e pela hospedagem). O lote precisa terminar bem antes disso.
  const busca = simularPncp({ totalPaginas: 500 });

  const { resumo } = await coletar(relogioQueAndaPorPagina(60_000));

  expect(paginasPedidas(busca)).toEqual([1, 2]);
  expect(resumo.proximaPagina).toBe(3);
});

test("funciona sem aoReceberPagina", async () => {
  simularPncp({ totalPaginas: 2 });

  const resumo = await coleta.coletarPropostasAbertas({
    dataFinal: "20261130",
    pausaMs: 0,
  });

  expect(resumo.totalEditais).toBe(2);
});
