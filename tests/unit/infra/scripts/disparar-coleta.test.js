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

test("o erro traz o status da resposta do cron", async () => {
  // O agendador (agendar-coletas.js) troca a incremental pela completa
  // quando o cron responde 409: não há coleta anterior.
  simularCron([409]);

  await expect(disparar({ modo: "incremental" })).rejects.toMatchObject({
    status: 409,
  });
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

// modo "origem": confere a fase nas plataformas de origem
// (models/conferencia-na-origem.js), em lotes, até não restar nenhum.
describe("conferência na origem", () => {
  test("chama ?modo=origem&limite=100 até não restar nenhum e soma o que conferiu", async () => {
    const cron = simularCron([
      {
        modo: "origem",
        conferidos: 100,
        estados: { aceitando: 85, nao_aceitando: 10, nao_confirmado: 5 },
        motivos: { timeout: 3, fase_desconhecida: 2 },
        adiados: 4,
        restantes: 20,
      },
      {
        modo: "origem",
        conferidos: 20,
        estados: { aceitando: 18, nao_confirmado: 2 },
        motivos: { timeout: 1, limite_de_consulta: 1 },
        adiados: 0,
        restantes: 0,
      },
    ]);

    const total = await disparar({ modo: "origem" });

    expect(cron).toHaveBeenCalledTimes(2);
    const url = new URL(cron.mock.calls[0][0]);
    expect(url.searchParams.get("modo")).toBe("origem");
    expect(url.searchParams.get("limite")).toBe("100");
    expect(url.searchParams.has("paginaInicial")).toBe(false);
    expect(total).toEqual({
      chamadas: 2,
      conferidos: 120,
      estados: { aceitando: 103, nao_aceitando: 10, nao_confirmado: 7 },
      motivos: { timeout: 4, fase_desconhecida: 2, limite_de_consulta: 1 },
      adiados: 4,
    });
  });

  test("uma chamada que não conferiu nenhum encerra, mesmo com restantes", async () => {
    // Evita repetir para sempre se a mesma página ficar travada.
    const cron = simularCron([
      { modo: "origem", conferidos: 0, estados: {}, restantes: 5 },
    ]);

    await disparar({ modo: "origem" });

    expect(cron).toHaveBeenCalledTimes(1);
  });

  test("para no limite de chamadas", async () => {
    simularCron(
      Array.from({ length: 5 }, () => ({
        modo: "origem",
        conferidos: 100,
        estados: { aceitando: 100 },
        restantes: 1000,
      })),
    );

    await expect(
      disparar({ modo: "origem", limiteDeChamadas: 3 }),
    ).rejects.toThrow(/limite de 3 chamadas/);
  });
});

// modo "atos": os contratos e atas atualizados no PNCP, em lotes, até o
// cron dizer que não há próxima.
describe("contratos e atas", () => {
  test("atualizados: repete com o coletaId até não haver próxima, somando o que salvou", async () => {
    const cron = simularCron([
      {
        modo: "atos",
        coleta_id: "id-dos-atos",
        salvos: 10,
        proxima: { tipo: "contratos", pagina: 11 },
      },
      { modo: "atos", coleta_id: "id-dos-atos", salvos: 3, proxima: null },
    ]);

    const total = await disparar({ modo: "atos" });

    expect(total).toEqual({ chamadas: 2, salvos: 13 });
    const primeira = new URL(cron.mock.calls[0][0]);
    const segunda = new URL(cron.mock.calls[1][0]);
    expect(primeira.searchParams.get("modo")).toBe("atos");
    expect(primeira.searchParams.get("limiteDePaginas")).toBe("10");
    expect(primeira.searchParams.has("coletaId")).toBe(false);
    expect(segunda.searchParams.get("coletaId")).toBe("id-dos-atos");
  });

  test("antigos: carrega 20 órgãos por chamada até não restar nenhum", async () => {
    const cron = simularCron([
      { modo: "atos-antigos", orgaos: 20, salvos: 40, erros: 0, restantes: 5 },
      { modo: "atos-antigos", orgaos: 5, salvos: 2, erros: 0, restantes: 0 },
    ]);

    const total = await disparar({ modo: "atos-antigos" });

    expect(total).toEqual({ chamadas: 2, orgaos: 25, salvos: 42, erros: 0 });
    expect(new URL(cron.mock.calls[0][0]).searchParams.get("limite")).toBe(
      "20",
    );
  });

  test("antigos: chamada que não carregou nenhum órgão encerra", async () => {
    const cron = simularCron([
      { modo: "atos-antigos", orgaos: 0, salvos: 0, erros: 3, restantes: 3 },
    ]);

    await disparar({ modo: "atos-antigos" });

    expect(cron).toHaveBeenCalledTimes(1);
  });
});
