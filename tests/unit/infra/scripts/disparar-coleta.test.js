const {
  dispararColeta,
} = require("../../../../infra/scripts/disparar-coleta.js");

const URL_DO_CRON = "https://shoyu.exemplo/api/v1/cron";

// Simula o endpoint do cron: cada item de `respostas` responde uma chamada.
// Um número vira uma resposta de erro com aquele status.
function simularCron(respostas) {
  const fila = [...respostas];

  return jest.spyOn(global, "fetch").mockImplementation(async () => {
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
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    itens: 0,
    arquivos: 0,
    erros: 0,
    duracao_ms: 10,
    coleta_id: "id-da-coleta",
    proxima_pagina: null,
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

test("chama o cron em lotes até não haver próxima página e soma o resultado", async () => {
  const cron = simularCron([
    lote({
      novos: 3,
      inalterados: 2,
      itens: 40,
      arquivos: 7,
      proxima_pagina: 6,
    }),
    lote({ atualizados: 1, erros: 1, proxima_pagina: 11 }),
    lote({ novos: 1 }),
  ]);

  const total = await disparar();

  expect(urlsChamadas(cron)).toEqual([
    `${URL_DO_CRON}?limiteDePaginas=5&paginaInicial=1`,
    `${URL_DO_CRON}?limiteDePaginas=5&paginaInicial=6&coletaId=id-da-coleta`,
    `${URL_DO_CRON}?limiteDePaginas=5&paginaInicial=11&coletaId=id-da-coleta`,
  ]);
  expect(total).toEqual({
    chamadas: 3,
    novos: 4,
    atualizados: 1,
    inalterados: 2,
    itens: 40,
    arquivos: 7,
    erros: 1,
    ignorados: 0,
    chamadasAoPncp: 0,
    recusas429: 0,
    temposEsgotados: 0,
  });
});

test("modo incremental: pede o modo e continua pela modalidade e página", async () => {
  const cron = simularCron([
    lote({ proxima_modalidade: 6, proxima_pagina: 3 }),
    lote({ proxima_modalidade: 8, proxima_pagina: 1 }),
    lote(),
  ]);

  await disparar({ modo: "incremental" });

  expect(urlsChamadas(cron)).toEqual([
    `${URL_DO_CRON}?modo=incremental&limiteDePaginas=5&paginaInicial=1`,
    `${URL_DO_CRON}?modo=incremental&limiteDePaginas=5&paginaInicial=3&coletaId=id-da-coleta&modalidade=6`,
    `${URL_DO_CRON}?modo=incremental&limiteDePaginas=5&paginaInicial=1&coletaId=id-da-coleta&modalidade=8`,
  ]);
});

test("soma os ignorados e as medições das chamadas ao PNCP", async () => {
  simularCron([
    lote({
      ignorados: 30,
      chamadas: 20,
      recusas_429: 2,
      tempos_esgotados: 1,
      proxima_pagina: 2,
    }),
    lote({ ignorados: 5, chamadas: 10, recusas_429: 1 }),
  ]);

  const total = await disparar();

  expect(total).toMatchObject({
    ignorados: 35,
    chamadasAoPncp: 30,
    recusas429: 3,
    temposEsgotados: 1,
  });
});

test("envia o segredo no cabeçalho Authorization", async () => {
  const cron = simularCron([lote()]);

  await disparar();

  expect(cron.mock.calls[0][1]).toMatchObject({
    headers: { Authorization: "Bearer segredo-de-teste" },
  });
});

test("repete a chamada que falhou", async () => {
  const cron = simularCron([
    lote({ proxima_pagina: 6 }),
    502,
    new Error("fetch failed"),
    lote({ novos: 1 }),
  ]);

  const total = await disparar();

  expect(cron).toHaveBeenCalledTimes(4);
  expect(total).toMatchObject({ chamadas: 2, novos: 1 });
});

test("desiste quando a mesma chamada falha 3 vezes", async () => {
  const cron = simularCron([500, 500, 500, lote()]);

  await expect(disparar()).rejects.toThrow("status 500");
  expect(cron).toHaveBeenCalledTimes(3);
});

test("401 não é repetido: o segredo está errado", async () => {
  const cron = simularCron([401, lote()]);

  await expect(disparar()).rejects.toThrow("status 401");
  expect(cron).toHaveBeenCalledTimes(1);
});

test("falha quando a coleta é interrompida", async () => {
  simularCron([lote({ interrompida: true })]);

  await expect(disparar()).rejects.toThrow("interrompida");
});

test("limiteDeChamadas impede um laço sem fim", async () => {
  const cron = simularCron([
    lote({ proxima_pagina: 6 }),
    lote({ proxima_pagina: 11 }),
    lote({ proxima_pagina: 16 }),
  ]);

  await expect(disparar({ limiteDeChamadas: 2 })).rejects.toThrow(
    "limite de 2 chamadas",
  );
  expect(cron).toHaveBeenCalledTimes(2);
});

test("sem url ou sem segredo, nem tenta", async () => {
  const cron = simularCron([lote()]);

  await expect(disparar({ url: "" })).rejects.toThrow("CRON_URL");
  await expect(disparar({ segredo: undefined })).rejects.toThrow("CRON_SECRET");
  expect(cron).not.toHaveBeenCalled();
});
