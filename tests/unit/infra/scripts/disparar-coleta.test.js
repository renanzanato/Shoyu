const fs = require("node:fs");
const path = require("node:path");
const { builtinModules } = require("node:module");
const {
  dispararColeta,
} = require("../../../../infra/scripts/disparar-coleta.js");

const URL_DO_CRON = "https://shoyu.exemplo/api/v1/cron";

// Cria um transporte HTTP (fetch) em memória: cada item de `respostas` responde
// uma chamada. Um número vira erro HTTP com aquele status; um Error rejeita.
function criarFetchSimulado(respostas) {
  const fila = [...respostas];

  return jest.fn(async () => {
    const resposta = fila.shift();

    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return { ok: false, status: resposta, text: async () => "erro" };
    }

    return { ok: true, status: 200, json: async () => resposta };
  });
}

function lote(campos) {
  return {
    modo: "completa",
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    itens: 0,
    arquivos: 0,
    erros: 0,
    ignorados: 0,
    chamadas: 0,
    recusas_429: 0,
    tempos_esgotados: 0,
    duracao_ms: 10,
    coleta_id: "id-da-coleta",
    proximo: null,
    restantes: 0,
    interrompida: false,
    ...campos,
  };
}

function disparar(opcoes = {}) {
  return dispararColeta({
    url: URL_DO_CRON,
    segredo: "segredo-de-teste",
    paginasPorChamada: 5,
    esperar: async () => {},
    avisar: () => {},
    ...opcoes,
  });
}

function urlsChamadas(fetchSimulado) {
  return fetchSimulado.mock.calls.map(([url]) => url);
}

afterEach(() => {
  jest.restoreAllMocks();
});

test("drena lotes via proximo opaco até proximo ser null e acumula contagens e medidas", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({
      novos: 3,
      inalterados: 2,
      itens: 40,
      arquivos: 7,
      ignorados: 30,
      chamadas: 20,
      recusas_429: 2,
      tempos_esgotados: 1,
      proximo: "cursor-2",
      restantes: 2,
    }),
    lote({
      atualizados: 1,
      erros: 1,
      ignorados: 5,
      chamadas: 10,
      recusas_429: 1,
      proximo: "cursor-3",
      restantes: 1,
    }),
    lote({ novos: 1, proximo: null, restantes: 0 }),
  ]);

  const total = await disparar({ fetch: fetchSimulado });

  expect(urlsChamadas(fetchSimulado)).toEqual([
    `${URL_DO_CRON}?limite=5`,
    `${URL_DO_CRON}?limite=5&proximo=cursor-2`,
    `${URL_DO_CRON}?limite=5&proximo=cursor-3`,
  ]);
  expect(total).toEqual({
    chamadas: 3,
    restantes: 0,
    coleta_id: "id-da-coleta",
    novos: 4,
    atualizados: 1,
    inalterados: 2,
    itens: 40,
    arquivos: 7,
    erros: 1,
    ignorados: 35,
    chamadasAoPncp: 30,
    recusas429: 3,
    temposEsgotados: 1,
  });
});

test("modo incremental usa o mesmo contrato de lote uniforme (modo + limite + proximo)", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({ modo: "incremental", novos: 2, proximo: "inc-2", restantes: 2 }),
    lote({ modo: "incremental", novos: 1, proximo: "inc-3", restantes: 1 }),
    lote({ modo: "incremental", novos: 1, proximo: null, restantes: 0 }),
  ]);

  const total = await disparar({ modo: "incremental", fetch: fetchSimulado });

  expect(urlsChamadas(fetchSimulado)).toEqual([
    `${URL_DO_CRON}?modo=incremental&limite=5`,
    `${URL_DO_CRON}?modo=incremental&limite=5&proximo=inc-2`,
    `${URL_DO_CRON}?modo=incremental&limite=5&proximo=inc-3`,
  ]);
  expect(total).toMatchObject({
    chamadas: 3,
    novos: 4,
    restantes: 0,
  });
});

test("fetch injetado não aciona global.fetch; sem injeção, usa globalThis.fetch", async () => {
  const spyGlobal = jest
    .spyOn(global, "fetch")
    .mockResolvedValue({ ok: true, status: 200, json: async () => lote() });
  const fetchInjetado = criarFetchSimulado([lote({ novos: 2 })]);

  const comInjecao = await disparar({ fetch: fetchInjetado });

  expect(comInjecao).toMatchObject({ chamadas: 1, novos: 2 });
  expect(fetchInjetado).toHaveBeenCalledTimes(1);
  expect(spyGlobal).not.toHaveBeenCalled();

  const semInjecao = await disparar();

  expect(semInjecao).toMatchObject({ chamadas: 1, novos: 0 });
  expect(spyGlobal).toHaveBeenCalledTimes(1);
});

test("envia o segredo no cabeçalho Authorization", async () => {
  const fetchSimulado = criarFetchSimulado([lote()]);

  await disparar({ fetch: fetchSimulado });

  expect(fetchSimulado.mock.calls[0][1]).toMatchObject({
    headers: { Authorization: "Bearer segredo-de-teste" },
  });
});

test("repete a chamada que falhou com espera progressiva", async () => {
  const esperas = [];
  const fetchSimulado = criarFetchSimulado([
    lote({ proximo: "cursor-2", restantes: 1 }),
    502,
    new Error("fetch failed"),
    lote({ novos: 1, proximo: null, restantes: 0 }),
  ]);

  const total = await disparar({
    fetch: fetchSimulado,
    esperar: async (ms) => esperas.push(ms),
  });

  expect(fetchSimulado).toHaveBeenCalledTimes(4);
  expect(esperas).toEqual([5000, 10000]);
  expect(total).toMatchObject({ chamadas: 2, novos: 1 });
});

test("desiste quando a mesma chamada falha 3 vezes", async () => {
  const fetchSimulado = criarFetchSimulado([500, 500, 500, lote()]);

  await expect(disparar({ fetch: fetchSimulado })).rejects.toThrow(
    "status 500",
  );
  expect(fetchSimulado).toHaveBeenCalledTimes(3);
});

test("401 não é repetido: o segredo está errado", async () => {
  const fetchSimulado = criarFetchSimulado([401, lote()]);

  await expect(disparar({ fetch: fetchSimulado })).rejects.toThrow(
    "status 401",
  );
  expect(fetchSimulado).toHaveBeenCalledTimes(1);
});

test("o erro traz o status da resposta do cron", async () => {
  // O agendador (agendar-coletas.js) troca a incremental pela completa
  // quando o cron responde 409: não há coleta anterior.
  const fetchSimulado = criarFetchSimulado([409]);

  await expect(
    disparar({ modo: "incremental", fetch: fetchSimulado }),
  ).rejects.toMatchObject({
    status: 409,
  });
});

test("falha quando a coleta é interrompida e preserva coletaId no erro", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({
      coleta_id: "id-interrompida",
      interrompida: true,
      proximo: null,
      restantes: null,
    }),
  ]);

  await expect(disparar({ fetch: fetchSimulado })).rejects.toMatchObject({
    message: expect.stringContaining("interrompida"),
    coletaId: "id-interrompida",
  });
});

test("falha em lote posterior preserva coletaId já recebido no erro", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({
      coleta_id: "id-lote-1",
      novos: 2,
      proximo: "cursor-2",
      restantes: 1,
    }),
    500,
    500,
    500,
  ]);

  await expect(disparar({ fetch: fetchSimulado })).rejects.toMatchObject({
    status: 500,
    coletaId: "id-lote-1",
  });
});

test("limiteDeChamadas impede um laço sem fim em qualquer modo", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({ proximo: "p2", restantes: 10 }),
    lote({ proximo: "p3", restantes: 9 }),
    lote({ proximo: "p4", restantes: 8 }),
  ]);

  await expect(
    disparar({ limiteDeChamadas: 2, fetch: fetchSimulado }),
  ).rejects.toThrow("limite de 2 chamadas");
  expect(fetchSimulado).toHaveBeenCalledTimes(2);
});

test("encerra quando restantes é 0 mesmo se proximo vier preenchido", async () => {
  const fetchSimulado = criarFetchSimulado([
    lote({ novos: 2, proximo: "sobra", restantes: 0 }),
    lote({ novos: 99 }),
  ]);

  const total = await disparar({ fetch: fetchSimulado });

  expect(fetchSimulado).toHaveBeenCalledTimes(1);
  expect(total).toMatchObject({ chamadas: 1, novos: 2, restantes: 0 });
});

test("sem url ou sem segredo, nem tenta", async () => {
  const fetchSimulado = criarFetchSimulado([lote()]);

  await expect(disparar({ url: "", fetch: fetchSimulado })).rejects.toThrow(
    "CRON_URL",
  );
  await expect(
    disparar({ segredo: undefined, fetch: fetchSimulado }),
  ).rejects.toThrow("CRON_SECRET");
  expect(fetchSimulado).not.toHaveBeenCalled();
});

describe("todos os modos usam o mesmo laço genérico de drenagem", () => {
  test("origem: soma conferidos, adiados, estados e motivos até zerar restantes", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "origem",
        conferidos: 100,
        estados: { aceitando: 85, nao_aceitando: 10, nao_confirmado: 5 },
        motivos: { timeout: 3, fase_desconhecida: 2 },
        adiados: 4,
        proximo: "origem-2",
        restantes: 20,
      },
      {
        modo: "origem",
        conferidos: 20,
        estados: { aceitando: 18, nao_confirmado: 2 },
        motivos: { timeout: 1, limite_de_consulta: 1 },
        adiados: 0,
        proximo: null,
        restantes: 0,
      },
    ]);

    const total = await disparar({ modo: "origem", fetch: fetchSimulado });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=origem&limite=750&proximo=origem-2`,
    ]);
    expect(total).toEqual({
      chamadas: 2,
      restantes: 0,
      conferidos: 120,
      estados: { aceitando: 103, nao_aceitando: 10, nao_confirmado: 7 },
      motivos: { timeout: 4, fase_desconhecida: 2, limite_de_consulta: 1 },
      adiados: 4,
    });
  });

  test("origem: proximo null encerra imediatamente, mesmo com restantes > 0", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "origem",
        conferidos: 0,
        estados: {},
        motivos: {},
        adiados: 0,
        proximo: null,
        restantes: 5,
      },
    ]);

    const total = await disparar({ modo: "origem", fetch: fetchSimulado });

    expect(fetchSimulado).toHaveBeenCalledTimes(1);
    expect(total).toMatchObject({ chamadas: 1, conferidos: 0, restantes: 5 });
  });

  test("atos: continua quando restantes é null e proximo não é null, somando salvos", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "atos",
        coleta_id: "id-dos-atos",
        salvos: 10,
        chamadas: 10,
        recusas_429: 0,
        tempos_esgotados: 0,
        proximo: "atos-2",
        restantes: null,
      },
      {
        modo: "atos",
        coleta_id: "id-dos-atos",
        salvos: 3,
        chamadas: 2,
        recusas_429: 1,
        tempos_esgotados: 0,
        proximo: null,
        restantes: 0,
      },
    ]);

    const total = await disparar({ modo: "atos", fetch: fetchSimulado });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=atos&limite=10`,
      `${URL_DO_CRON}?modo=atos&limite=10&proximo=atos-2`,
    ]);
    expect(total).toEqual({
      chamadas: 2,
      restantes: 0,
      coleta_id: "id-dos-atos",
      salvos: 13,
      chamadasAoPncp: 12,
      recusas429: 1,
      temposEsgotados: 0,
    });
  });

  test("atos-antigos: drena em lotes de 20 órgãos e encerra se proximo vier null", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "atos-antigos",
        orgaos: 20,
        salvos: 40,
        erros: 0,
        proximo: "antigos-2",
        restantes: 5,
      },
      {
        modo: "atos-antigos",
        orgaos: 0,
        salvos: 0,
        erros: 5,
        proximo: null,
        restantes: 5,
      },
    ]);

    const total = await disparar({
      modo: "atos-antigos",
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=atos-antigos&limite=20`,
      `${URL_DO_CRON}?modo=atos-antigos&limite=20&proximo=antigos-2`,
    ]);
    expect(total).toEqual({
      chamadas: 2,
      restantes: 5,
      orgaos: 20,
      salvos: 40,
      erros: 5,
    });
  });

  test("revalidacao: drena em lotes de 50 editais e soma contagens", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "revalidacao",
        revalidacao_id: "rev-1",
        candidatos: 50,
        atualizados: 4,
        inalterados: 46,
        erros: 0,
        proximo: "rev-2",
        restantes: 10,
      },
      {
        modo: "revalidacao",
        revalidacao_id: "rev-2",
        candidatos: 10,
        atualizados: 1,
        inalterados: 9,
        erros: 0,
        proximo: null,
        restantes: 0,
      },
    ]);

    const total = await disparar({ modo: "revalidacao", fetch: fetchSimulado });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=revalidacao&limite=50`,
      `${URL_DO_CRON}?modo=revalidacao&limite=50&proximo=rev-2`,
    ]);
    expect(total).toEqual({
      chamadas: 2,
      restantes: 0,
      candidatos: 60,
      atualizados: 5,
      inalterados: 55,
      erros: 0,
    });
  });

  test("modo detalhes usa limite padrão de 25 e drena até zerar restantes", async () => {
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "detalhes",
        hidratados: 25,
        itens: 120,
        arquivos: 15,
        arquivos_adiados: 10,
        proximo: "det-2",
        restantes: 10,
      },
      {
        modo: "detalhes",
        hidratados: 10,
        itens: 40,
        arquivos: 5,
        arquivos_adiados: 5,
        proximo: null,
        restantes: 0,
      },
    ]);

    const total = await disparar({
      modo: "detalhes",
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=detalhes&limite=25`,
      `${URL_DO_CRON}?modo=detalhes&limite=25&proximo=det-2`,
    ]);
    expect(total).toEqual({
      chamadas: 2,
      restantes: 0,
      hidratados: 35,
      itens: 160,
      arquivos: 20,
      arquivos_adiados: 15,
    });
  });

  test("modo qualidade encerra em 1 chamada, encaminha coletaId opcional e não soma indicadores", async () => {
    const avisos = [];
    const fetchSimulado = criarFetchSimulado([
      {
        modo: "qualidade",
        coleta_id: "11111111-1111-4111-8111-111111111111",
        no_feed: 42,
        confirmados: 10,
        divergencias: 2,
        duracao_ms: 15,
        indicadores: {
          medidoEm: "2026-11-27T17:00:00.000Z",
          origem: { confirmados: 10, divergencias: 2 },
        },
        proximo: null,
        restantes: 0,
      },
      {
        modo: "qualidade",
        coleta_id: "22222222-2222-4222-8222-222222222222",
        no_feed: 5,
        confirmados: 3,
        divergencias: 0,
        duracao_ms: 8,
        indicadores: { medidoEm: "2026-11-27T18:00:00.000Z" },
        proximo: null,
        restantes: 0,
      },
    ]);

    const comId = await disparar({
      modo: "qualidade",
      coletaId: "11111111-1111-4111-8111-111111111111",
      fetch: fetchSimulado,
      avisar: (texto) => avisos.push(texto),
    });

    const semId = await disparar({
      modo: "qualidade",
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=qualidade&coletaId=11111111-1111-4111-8111-111111111111`,
      `${URL_DO_CRON}?modo=qualidade`,
    ]);
    expect(comId).toEqual({
      chamadas: 1,
      restantes: 0,
      coleta_id: "11111111-1111-4111-8111-111111111111",
      no_feed: 42,
      confirmados: 10,
      divergencias: 2,
    });
    expect(semId).toEqual({
      chamadas: 1,
      restantes: 0,
      coleta_id: "22222222-2222-4222-8222-222222222222",
      no_feed: 5,
      confirmados: 3,
      divergencias: 0,
    });
    expect(avisos[0]).not.toContain("indicadores");
  });
});

describe("intercalação incremental em rodadas longas", () => {
  const MINUTO = 60 * 1000;

  test("intercala incremental entre lotes de detalhes quando o relógio passa do intervalo, retomando o cursor proximo", async () => {
    let instante = 0;
    const respostas = [
      // Lote 1 de detalhes (+40 min -> ainda abaixo de 60 min)
      {
        avancoMs: 40 * MINUTO,
        corpo: {
          modo: "detalhes",
          hidratados: 2,
          proximo: "det-2",
          restantes: 4,
        },
      },
      // Lote 2 de detalhes (+30 min -> 70 min >= 60 min -> intercala incremental!)
      {
        avancoMs: 30 * MINUTO,
        corpo: {
          modo: "detalhes",
          hidratados: 2,
          proximo: "det-3",
          restantes: 2,
        },
      },
      // Incremental intercalada (2 lotes)
      {
        avancoMs: 2 * MINUTO,
        corpo: lote({
          modo: "incremental",
          atualizados: 1,
          proximo: "inc-2",
          restantes: 1,
        }),
      },
      {
        avancoMs: 2 * MINUTO,
        corpo: lote({
          modo: "incremental",
          inalterados: 3,
          proximo: null,
          restantes: 0,
        }),
      },
      // Origem intercalada no mesmo ritmo: um lote já esgota os pendentes.
      {
        avancoMs: MINUTO,
        corpo: {
          modo: "origem",
          conferidos: 4,
          proximo: null,
          restantes: 0,
        },
      },
      // Retoma detalhes no cursor det-3
      {
        avancoMs: 20 * MINUTO,
        corpo: {
          modo: "detalhes",
          hidratados: 2,
          proximo: null,
          restantes: 0,
        },
      },
    ];

    const fetchSimulado = jest.fn(async () => {
      const proxima = respostas.shift();
      instante += proxima.avancoMs;

      return { ok: true, status: 200, json: async () => proxima.corpo };
    });

    const total = await disparar({
      modo: "detalhes",
      limite: 2,
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=detalhes&limite=2`,
      `${URL_DO_CRON}?modo=detalhes&limite=2&proximo=det-2`,
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=incremental&limite=5&proximo=inc-2`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=detalhes&limite=2&proximo=det-3`,
    ]);
    expect(total).toMatchObject({
      chamadas: 3,
      hidratados: 6,
      intercalacoes: 1,
      intercalacoesDeOrigem: 1,
      restantes: 0,
    });
  });

  test("409 na intercalação incremental (primeira completa sem coleta anterior) não interrompe o modo principal", async () => {
    let instante = 0;
    const fila = [
      () => {
        instante += 70 * MINUTO;
        return {
          ok: true,
          status: 200,
          json: async () => lote({ novos: 5, proximo: "comp-2", restantes: 1 }),
        };
      },
      // Incremental intercalada responde 409 (ainda não existe coleta terminada)
      () => ({ ok: false, status: 409, text: async () => "sem coleta" }),
      // A origem intercalada roda mesmo sem incremental de onde partir.
      () => ({
        ok: true,
        status: 200,
        json: async () => ({
          modo: "origem",
          conferidos: 2,
          proximo: null,
          restantes: 0,
        }),
      }),
      // Retoma completa normalmente
      () => {
        instante += 10 * MINUTO;
        return {
          ok: true,
          status: 200,
          json: async () => lote({ novos: 3, proximo: null, restantes: 0 }),
        };
      },
    ];
    const fetchSimulado = jest.fn(async () => fila.shift()());

    const total = await disparar({
      modo: "completa",
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=completa&limite=5`,
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=completa&limite=5&proximo=comp-2`,
    ]);
    expect(total).toMatchObject({
      chamadas: 2,
      novos: 8,
      intercalacoesDeOrigem: 1,
      restantes: 0,
    });
  });

  test("falha na conferência intercalada não interrompe o modo principal", async () => {
    let instante = 0;
    const fila = [
      () => {
        instante += 70 * MINUTO;
        return {
          ok: true,
          status: 200,
          json: async () => lote({ novos: 1, proximo: "comp-2", restantes: 1 }),
        };
      },
      () => ({ ok: false, status: 409, text: async () => "sem coleta" }),
      // 500 é repetido três vezes antes de desistir da conferência.
      () => ({ ok: false, status: 500, text: async () => "origem fora" }),
      () => ({ ok: false, status: 500, text: async () => "origem fora" }),
      () => ({ ok: false, status: 500, text: async () => "origem fora" }),
      () => {
        instante += 5 * MINUTO;
        return {
          ok: true,
          status: 200,
          json: async () => lote({ novos: 2, proximo: null, restantes: 0 }),
        };
      },
    ];
    const fetchSimulado = jest.fn(async () => fila.shift()());

    const total = await disparar({
      modo: "completa",
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=completa&limite=5`,
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=completa&limite=5&proximo=comp-2`,
    ]);
    expect(total).toMatchObject({
      chamadas: 2,
      novos: 3,
      intercalacoesDeOrigemComErro: 1,
      restantes: 0,
    });
  });

  test("a conferência na origem longa intercala a incremental e não a si mesma", async () => {
    let instante = 0;
    const fila = [
      {
        modo: "origem",
        conferidos: 1,
        proximo: "ori-2",
        restantes: 1,
      },
      lote({
        modo: "incremental",
        inalterados: 1,
        proximo: null,
        restantes: 0,
      }),
      {
        modo: "origem",
        conferidos: 1,
        proximo: null,
        restantes: 0,
      },
    ];
    const fetchSimulado = jest.fn(async () => {
      instante += 70 * MINUTO;

      return { ok: true, status: 200, json: async () => fila.shift() };
    });

    const total = await disparar({
      modo: "origem",
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=origem&limite=750&proximo=ori-2`,
    ]);
    expect(total).toMatchObject({
      chamadas: 2,
      conferidos: 2,
      intercalacoes: 1,
      restantes: 0,
    });
    expect(total.intercalacoesDeOrigem).toBeUndefined();
  });

  test("a intercalação de origem faz um lote e volta ao modo principal", async () => {
    let instante = 0;
    const fila = [
      () => {
        instante += 70 * MINUTO;
        return {
          ok: true,
          status: 200,
          json: async () => lote({ novos: 5, proximo: "comp-2", restantes: 1 }),
        };
      },
      // Incremental intercalada esgota os pendentes.
      () => ({
        ok: true,
        status: 200,
        json: async () =>
          lote({ modo: "incremental", proximo: null, restantes: 0 }),
      }),
      // Origem com milhares de restantes: um lote só, sem segurar a completa
      // por horas dentro da intercalação.
      () => ({
        ok: true,
        status: 200,
        json: async () => ({
          modo: "origem",
          conferidos: 100,
          proximo: "ori-2",
          restantes: 6509,
        }),
      }),
      () => ({
        ok: true,
        status: 200,
        json: async () => lote({ novos: 3, proximo: null, restantes: 0 }),
      }),
    ];
    const fetchSimulado = jest.fn(async () => fila.shift()());
    const total = await disparar({
      modo: "completa",
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=completa&limite=5`,
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=origem&limite=750`,
      `${URL_DO_CRON}?modo=completa&limite=5&proximo=comp-2`,
    ]);
    expect(total).toMatchObject({
      chamadas: 2,
      novos: 8,
      intercalacoesDeOrigem: 1,
      restantes: 0,
    });
    expect(total.intercalacoesDeOrigemComErro).toBeUndefined();
  });

  test("modo incremental nunca intercala a si mesmo mesmo em rodada longa", async () => {
    let instante = 0;
    const fila = [
      lote({ modo: "incremental", novos: 1, proximo: "inc-2", restantes: 1 }),
      lote({ modo: "incremental", novos: 1, proximo: null, restantes: 0 }),
    ];
    const fetchSimulado = jest.fn(async () => {
      instante += 90 * MINUTO;
      return { ok: true, status: 200, json: async () => fila.shift() };
    });

    const total = await disparar({
      modo: "incremental",
      agora: () => instante,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchSimulado,
    });

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${URL_DO_CRON}?modo=incremental&limite=5`,
      `${URL_DO_CRON}?modo=incremental&limite=5&proximo=inc-2`,
    ]);
    expect(total).toMatchObject({ chamadas: 2, novos: 2, restantes: 0 });
  });
});

test("disparar-coleta.js não depende de nenhum pacote externo", () => {
  const codigo = fs.readFileSync(
    path.join(__dirname, "../../../../infra/scripts/disparar-coleta.js"),
    "utf8",
  );
  const builtIns = new Set([
    ...builtinModules,
    ...builtinModules.map((mod) => `node:${mod}`),
  ]);
  const especificadores = [
    ...codigo.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g),
    ...codigo.matchAll(/\bfrom\s+["']([^"']+)["']/g),
  ].map(([, nome]) => nome);

  const externos = especificadores.filter((nome) => !builtIns.has(nome));

  expect(externos).toEqual([]);
});
