const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const atosDaCompra = require("../../../../models/atos-da-compra.js");
const { simularFetchDoPncp } = require("../../pncp-simulado.js");

// Contratos e atas de registro de preço que o PNCP liga a uma compra
// (numeroControlePncpCompra). A elegibilidade usa: com contrato ou ata, a
// disputa já aconteceu (models/elegibilidade.js). O Shoyu guarda só os das
// compras que ele tem (tabela atos_da_compra).

beforeEach(limpar);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

// Números de controle no formato do PNCP, com um CNPJ que não existe.
const CNPJ = "00000000000191";
const OUTRO_CNPJ = "00000000000272";
const COMPRA = `${CNPJ}-1-000041/2026`;
const OUTRA_COMPRA = `${CNPJ}-1-000042/2026`;
const DESCONHECIDA = `${CNPJ}-1-000099/2026`;

function contrato(compra, sequencial, campos = {}) {
  return {
    numeroControlePNCP: `${CNPJ}-2-${String(sequencial).padStart(6, "0")}/2026`,
    numeroControlePncpCompra: compra,
    dataAssinatura: "2026-06-08",
    nomeRazaoSocialFornecedor: "FORNECEDOR DE TESTE LTDA",
    orgaoEntidade: { cnpj: CNPJ },
    ...campos,
  };
}

// Como vem de /atas/atualizacao.
function ataAtualizada(compra, sequencial, campos = {}) {
  return {
    numeroControlePNCPAta: `${compra}-${String(sequencial).padStart(6, "0")}`,
    numeroControlePNCPCompra: compra,
    dataAssinatura: "2025-04-03",
    cancelado: false,
    ...campos,
  };
}

async function criarEdital(numero, campos = {}) {
  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Objeto de teste dos atos",
    modalidadeId: 6,
    dataPublicacaoPncp: "2026-03-10T10:00:00",
    dataEncerramentoProposta: new Date(
      Date.now() + 10 * 24 * 60 * 60 * 1000,
    ).toISOString(),
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    anoCompra: 2026,
    sequencialCompra: Number(numero.slice(-9, -5)),
    orgaoEntidade: { cnpj: CNPJ },
    ...campos,
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1 OR numero_controle_pncp_compra LIKE $2;",
    values: [`${CNPJ}-%`, `${OUTRO_CNPJ}-%`],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1 OR numero_controle_pncp LIKE $2;",
    values: [`${CNPJ}-%`, `${OUTRO_CNPJ}-%`],
  });
  await database.query({
    text: "DELETE FROM cargas_de_atos WHERE orgao_cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
  });
  await database.query("DELETE FROM coletas_de_atos;");
}

async function atosGuardados() {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, numero_controle_pncp_compra, tipo,
        to_char(data_assinatura, 'YYYY-MM-DD') AS data_assinatura,
        fornecedor, cancelado
      FROM atos_da_compra
      WHERE numero_controle_pncp_compra LIKE $1
      ORDER BY numero_controle_pncp;
    `,
    values: [`${CNPJ}-%`],
  });

  return resultado.rows;
}

// Simula as listagens de atualizados do PNCP na fronteira do fetch:
// `contratos` e `atas` são listas de páginas ou funções manipuladoras.
function simularAtualizados({ contratos = [], atas = [] } = {}) {
  function manipulador(origem) {
    if (typeof origem === "function") return origem;

    return ({ pagina }) =>
      origem.length === 0
        ? { status: 204 }
        : {
            data: origem[pagina - 1] ?? [],
            totalPaginas: origem.length,
          };
  }

  return simularFetchDoPncp({
    contratosAtualizados: manipulador(contratos),
    atasAtualizadas: manipulador(atas),
  });
}

function coletar(opcoes = {}) {
  return atosDaCompra.coletarAtualizados({
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });
}

describe("os atualizados do PNCP (toda hora)", () => {
  test("guarda só os contratos e atas das compras que o Shoyu tem", async () => {
    await criarEdital(COMPRA);
    await criarEdital(OUTRA_COMPRA);
    simularAtualizados({
      contratos: [[contrato(COMPRA, 20), contrato(DESCONHECIDA, 21)]],
      atas: [[ataAtualizada(OUTRA_COMPRA, 1)]],
    });

    const resultado = await coletar();

    expect(resultado).toMatchObject({
      salvos: 2,
      proximo: null,
      restantes: 0,
      chamadas: 2,
      recusas_429: 0,
      tempos_esgotados: 0,
    });
    expect(await atosGuardados()).toEqual([
      {
        numero_controle_pncp: `${CNPJ}-1-000042/2026-000001`,
        numero_controle_pncp_compra: OUTRA_COMPRA,
        tipo: "ata",
        data_assinatura: "2025-04-03",
        fornecedor: null,
        cancelado: false,
      },
      {
        numero_controle_pncp: `${CNPJ}-2-000020/2026`,
        numero_controle_pncp_compra: COMPRA,
        tipo: "contrato",
        data_assinatura: "2026-06-08",
        fornecedor: "FORNECEDOR DE TESTE LTDA",
        cancelado: false,
      },
    ]);
  });

  test("o mesmo ato de novo atualiza, não duplica (a ata cancelada fica cancelada)", async () => {
    await criarEdital(COMPRA);
    simularAtualizados({ atas: [[ataAtualizada(COMPRA, 1)]] });
    await coletar();
    simularAtualizados({
      atas: [[ataAtualizada(COMPRA, 1, { cancelado: true })]],
    });

    await coletar();

    expect(await atosGuardados()).toMatchObject([{ cancelado: true }]);
  });

  test("pede ao PNCP a janela de hoje, em páginas de 500, contratos e atas", async () => {
    const simulado = simularAtualizados({});

    await coletar({ agora: () => new Date("2026-11-20T15:00:00Z") });

    expect(simulado.porRota.contratosAtualizados).toEqual([
      expect.objectContaining({
        dataInicial: "20261120",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ]);
    expect(simulado.porRota.atasAtualizadas).toEqual([
      expect.objectContaining({
        dataInicial: "20261120",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ]);
  });

  test("a janela começa no dia em que começou a última coleta terminada", async () => {
    simularAtualizados({});
    await coletar({ agora: () => new Date("2026-11-18T23:30:00Z") });
    const simulado = simularAtualizados({});

    await coletar({ agora: () => new Date("2026-11-20T15:00:00Z") });

    // 18/11 23:30 em UTC ainda é 18/11 em Brasília.
    expect(simulado.porRota.contratosAtualizados).toEqual([
      expect.objectContaining({
        dataInicial: "20261118",
        dataFinal: "20261120",
      }),
    ]);
  });

  test("em lotes: devolve proximo e restantes e a chamada seguinte continua dali", async () => {
    await criarEdital(COMPRA);
    simularAtualizados({
      contratos: [
        [contrato(COMPRA, 1)],
        [contrato(COMPRA, 2)],
        [contrato(COMPRA, 3)],
      ],
      atas: [
        [ataAtualizada(COMPRA, 1)],
        [ataAtualizada(COMPRA, 2)],
        [ataAtualizada(COMPRA, 3)],
      ],
    });

    const primeiro = await coletar({ limite: 2 });

    expect(primeiro).toMatchObject({
      salvos: 2,
      proximo: {
        coletaId: primeiro.coleta_id,
        tipo: "contratos",
        pagina: 3,
      },
      // Ainda não consultou atas: total restante é desconhecido.
      restantes: null,
    });

    const segundo = await coletar({
      proximo: primeiro.proximo,
      limite: 2,
    });

    expect(segundo).toMatchObject({
      coleta_id: primeiro.coleta_id,
      salvos: 2,
      proximo: {
        coletaId: primeiro.coleta_id,
        tipo: "atas",
        pagina: 2,
      },
      // Já em atas (último tipo), restam as páginas 2 e 3.
      restantes: 2,
    });

    const terceiro = await coletar({
      proximo: segundo.proximo,
      limite: 2,
    });

    expect(terceiro).toMatchObject({
      coleta_id: primeiro.coleta_id,
      salvos: 2,
      proximo: null,
      restantes: 0,
    });
    expect(await atosGuardados()).toHaveLength(6);
  });

  test("repete automaticamente diante de 429, 5xx e timeout usando o cliente resiliente", async () => {
    await criarEdital(COMPRA);
    await criarEdital(OUTRA_COMPRA);

    const filaContratos = [
      { status: 429 },
      { status: 503 },
      { data: [contrato(COMPRA, 20)], totalPaginas: 1 },
    ];
    const filaAtas = [
      Object.assign(new Error("tempo esgotado"), { name: "TimeoutError" }),
      { data: [ataAtualizada(OUTRA_COMPRA, 1)], totalPaginas: 1 },
    ];
    const esperas = [];

    simularAtualizados({
      contratos: () => filaContratos.shift(),
      atas: () => {
        const proximo = filaAtas.shift();
        if (proximo instanceof Error) throw proximo;
        return proximo;
      },
    });

    const resultado = await coletar({
      esperar: async (ms) => esperas.push(ms),
    });

    expect(resultado).toMatchObject({
      salvos: 2,
      proximo: null,
      restantes: 0,
      chamadas: 5,
      recusas_429: 1,
      tempos_esgotados: 1,
    });
    // 10s do 429 + 2s da 2ª repetição (503) + pausa adaptada + 1s do timeout.
    expect(esperas).toEqual(expect.arrayContaining([10_000, 2_000, 1_000]));
    expect(await atosGuardados()).toHaveLength(2);
  });

  test("página que falha após todas as repetições: para, guarda o erro e não dá a coleta por terminada", async () => {
    const simulado = simularAtualizados({
      contratos: () => ({ status: 502 }),
    });

    await expect(coletar()).rejects.toThrow("PNCP respondeu com status 502");
    expect(simulado.porRota.contratosAtualizados).toHaveLength(4);

    const coletas = await database.query(
      "SELECT finalizada_em, erro FROM coletas_de_atos;",
    );
    expect(coletas.rows).toEqual([
      {
        finalizada_em: null,
        erro: expect.stringContaining("PNCP respondeu com status 502"),
      },
    ]);
  });
});

describe("a carga dos órgãos do feed (uma vez por órgão)", () => {
  test("contratos do órgão desde a compra mais antiga e as atas de cada compra", async () => {
    await criarEdital(COMPRA, { dataPublicacaoPncp: "2026-03-10T10:00:00" });
    await criarEdital(OUTRA_COMPRA, {
      dataPublicacaoPncp: "2026-05-02T10:00:00",
    });
    const simulado = simularFetchDoPncp({
      contratosDoOrgao: { data: [contrato(COMPRA, 20)], totalPaginas: 1 },
      atasDaCompra: ({ sequencial }) =>
        sequencial === 42
          ? [
              {
                numeroControlePNCP: `${OUTRA_COMPRA}-000001`,
                dataAssinatura: "2026-06-01",
                cancelado: false,
              },
            ]
          : [],
    });

    const resultado = await atosDaCompra.carregarOrgaos({
      agora: () => new Date("2026-11-20T15:00:00Z"),
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ],
    });

    expect(resultado).toMatchObject({
      orgaos: 1,
      salvos: 2,
      proximo: null,
      restantes: 0,
      chamadas: 3,
      recusas_429: 0,
      tempos_esgotados: 0,
    });
    expect(simulado.porRota.contratosDoOrgao).toEqual([
      expect.objectContaining({
        cnpj: CNPJ,
        dataInicial: "20260310",
        dataFinal: "20261120",
        pagina: 1,
        tamanhoPagina: 500,
      }),
    ]);
    expect(simulado.porRota.atasDaCompra).toHaveLength(2);
    expect((await atosGuardados()).map((ato) => ato.tipo).sort()).toEqual([
      "ata",
      "contrato",
    ]);
  });

  test("mais de 365 dias: divide a janela em pedaços que o PNCP aceita", async () => {
    await criarEdital(COMPRA, { dataPublicacaoPncp: "2024-08-29T10:00:00" });
    const simulado = simularFetchDoPncp({
      contratosDoOrgao: { status: 204 },
      atasDaCompra: [],
    });

    await atosDaCompra.carregarOrgaos({
      agora: () => new Date("2026-11-20T15:00:00Z"),
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ],
    });

    expect(
      simulado.porRota.contratosDoOrgao.map(({ dataInicial, dataFinal }) => [
        dataInicial,
        dataFinal,
      ]),
    ).toEqual([
      ["20240829", "20250828"],
      ["20250829", "20260828"],
      ["20260829", "20261120"],
    ]);
  });

  test("resiste a 504 repetidos e 429 com resfriamento dedicado em contratos e atas", async () => {
    await criarEdital(COMPRA);
    const filaContratos = [
      { status: 504 },
      { status: 504 },
      { data: [contrato(COMPRA, 20)], totalPaginas: 1 },
    ];
    const filaAtas = [
      { status: 429 },
      [
        {
          numeroControlePNCP: `${COMPRA}-000001`,
          dataAssinatura: "2026-06-01",
          cancelado: false,
        },
      ],
    ];
    const esperas = [];

    simularFetchDoPncp({
      contratosDoOrgao: () => filaContratos.shift(),
      atasDaCompra: () => filaAtas.shift(),
    });

    const resultado = await atosDaCompra.carregarOrgaos({
      pausaMs: 0,
      esperar: async (ms) => esperas.push(ms),
      cnpjs: [CNPJ],
    });

    expect(resultado).toMatchObject({
      orgaos: 1,
      salvos: 2,
      falhas: [],
      chamadas: 5,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(esperas).toEqual([1000, 2000, 10_000]);
  });

  test("o PNCP falha em todas as repetições: o órgão fica para depois, com o motivo", async () => {
    await criarEdital(COMPRA);
    const simulado = simularFetchDoPncp({
      contratosDoOrgao: { status: 504 },
      atasDaCompra: [],
    });

    const resultado = await atosDaCompra.carregarOrgaos({
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ],
    });

    expect(simulado.porRota.contratosDoOrgao).toHaveLength(4);
    expect(resultado).toMatchObject({
      orgaos: 0,
      erros: 1,
      falhas: [
        {
          cnpj: CNPJ,
          erro: expect.stringContaining("PNCP respondeu com status 504"),
        },
      ],
      proximo: null,
      restantes: 1,
      chamadas: 4,
      recusas_429: 0,
      tempos_esgotados: 0,
    });
  });

  test("em lotes de órgãos: devolve proximo enquanto há órgãos restantes", async () => {
    await criarEdital(COMPRA);
    await criarEdital(`${OUTRO_CNPJ}-1-000041/2026`, {
      orgaoEntidade: { cnpj: OUTRO_CNPJ },
    });
    simularFetchDoPncp({
      contratosDoOrgao: { status: 204 },
      atasDaCompra: [],
    });

    const primeiro = await atosDaCompra.carregarOrgaos({
      limite: 1,
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ, OUTRO_CNPJ],
    });

    expect(primeiro).toMatchObject({
      orgaos: 1,
      proximo: { continuar: true },
      restantes: 1,
    });

    const segundo = await atosDaCompra.carregarOrgaos({
      limite: 1,
      proximo: primeiro.proximo,
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ, OUTRO_CNPJ],
    });

    expect(segundo).toMatchObject({
      orgaos: 1,
      proximo: null,
      restantes: 0,
    });
  });

  test("órgão já carregado não carrega de novo", async () => {
    await criarEdital(COMPRA);
    const simulado = simularFetchDoPncp({
      contratosDoOrgao: { status: 204 },
      atasDaCompra: [],
    });
    const opcoes = {
      pausaMs: 0,
      esperar: async () => {},
      cnpjs: [CNPJ],
    };

    await atosDaCompra.carregarOrgaos(opcoes);
    const segunda = await atosDaCompra.carregarOrgaos(opcoes);

    expect(segunda.orgaos).toBe(0);
    expect(simulado.porRota.atasDaCompra).toHaveLength(1);
  });
});
