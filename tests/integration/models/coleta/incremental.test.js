const database = require("../../../../infra/database.js");
const coleta = require("../../../../models/coleta.js");
const { simularFetchDoPncp } = require("../../pncp-simulado.js");

const PREFIXO = "teste-coleta-incremental-";

// Datas no futuro, para a coleta de teste ser a mais recente mesmo com
// coletas de verdade no banco.
const INICIO_DA_ULTIMA_COLETA = new Date("2030-05-10T15:00:00Z");
const HOJE = new Date("2030-05-12T15:00:00Z");

const PRAZO_ABERTO = "2030-06-01T10:00:00";
const PRAZO_VENCIDO = "2030-05-01T10:00:00";

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2030,
    sequencialCompra: 1,
    objetoCompra: `Objeto do edital ${nome}`,
    dataAtualizacaoGlobal: "2030-05-11T10:00:00",
    dataEncerramentoProposta: PRAZO_ABERTO,
    orgaoEntidade: { cnpj: "11111111000111" },
    ...campos,
  };
}

// Simula o PNCP na fronteira do fetch. `modalidades` diz, para cada código de
// modalidade, a lista de páginas (cada página é uma lista de editais)
// atualizadas na janela.
function simularPncp(modalidades) {
  jest.restoreAllMocks();

  return simularFetchDoPncp({
    propostasAbertas: () => {
      throw new Error("a coleta incremental não usa a listagem de abertos");
    },
    atualizadas: ({ modalidade, pagina }) => {
      const paginas = modalidades[modalidade] ?? [];

      if (paginas.length === 0) {
        return { status: 204 };
      }

      return {
        data: paginas[pagina - 1] ?? [],
        totalRegistros: paginas.flat().length,
        totalPaginas: paginas.length,
      };
    },
  });
}

// As chamadas de coleta (não as de contagem, que pedem 10 por página).
function paginasPedidas(busca) {
  return busca.porRota.atualizadas
    .filter((consulta) => consulta.tamanhoPagina === 50)
    .map(({ modalidade, pagina }) => `${modalidade}/${pagina}`);
}

let idsDasColetasDeTeste = [];

async function inserirColeta(campos) {
  const colunas = Object.keys(campos);
  const posicoes = colunas.map((_, indice) => `$${indice + 1}`);

  const resultado = await database.query({
    text: `
      INSERT INTO coletas (${colunas.join(", ")})
      VALUES (${posicoes.join(", ")})
      RETURNING id;
    `,
    values: Object.values(campos),
  });

  idsDasColetasDeTeste.push(resultado.rows[0].id);
}

async function executar(opcoes = {}) {
  const resultado = await coleta.executar({
    modo: "incremental",
    hoje: HOJE,
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });

  if (resultado) idsDasColetasDeTeste.push(resultado.coleta_id);

  return resultado;
}

async function registro(id) {
  const resultado = await database.query({
    text: `
      SELECT *,
        to_char(data_inicial, 'YYYYMMDD') AS janela_inicial,
        to_char(data_final, 'YYYYMMDD') AS janela_final
      FROM coletas WHERE id = $1;
    `,
    values: [id],
  });

  return resultado.rows[0];
}

async function editaisSalvos() {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, objeto_compra
      FROM editais
      WHERE numero_controle_pncp LIKE $1
      ORDER BY numero_controle_pncp;
    `,
    values: [PREFIXO + "%"],
  });

  return resultado.rows;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM coletas WHERE id = ANY($1);",
    values: [idsDasColetasDeTeste],
  });

  idsDasColetasDeTeste = [];
}

beforeEach(async () => {
  await limpar();

  // A coleta anterior que serve de ponto de partida.
  await inserirColeta({
    iniciada_em: INICIO_DA_ULTIMA_COLETA,
    finalizada_em: new Date("2030-05-10T17:00:00Z"),
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

describe("janela", () => {
  test("vai do dia em que a última coleta terminada começou até hoje", async () => {
    // Coletas mais recentes, mas que não servem de ponto de partida.
    await inserirColeta({ iniciada_em: new Date("2030-05-11T12:00:00Z") });
    await inserirColeta({
      iniciada_em: new Date("2030-05-11T13:00:00Z"),
      finalizada_em: new Date("2030-05-11T14:00:00Z"),
      interrompida: true,
    });
    // Terminou, mas com erro: alguma página (ou edital) pode não ter vindo,
    // e a janela seguinte precisa cobrir o mesmo período de novo.
    await inserirColeta({
      iniciada_em: new Date("2030-05-11T15:00:00Z"),
      finalizada_em: new Date("2030-05-11T16:00:00Z"),
      erros: 2,
    });

    const busca = simularPncp({});

    const resultado = await executar();

    expect(busca.porRota.atualizadas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dataInicial: "20300510",
          dataFinal: "20300512",
        }),
      ]),
    );
    expect(await registro(resultado.coleta_id)).toMatchObject({
      modo: "incremental",
      janela_inicial: "20300510",
      janela_final: "20300512",
    });
  });

  test("o dia é o de Brasília", async () => {
    // 01:00 em UTC ainda é o dia anterior em Brasília.
    await database.query({
      text: "DELETE FROM coletas WHERE id = ANY($1);",
      values: [idsDasColetasDeTeste],
    });
    idsDasColetasDeTeste.length = 0;
    await inserirColeta({
      iniciada_em: new Date("2030-05-11T01:00:00Z"),
      finalizada_em: new Date("2030-05-11T02:00:00Z"),
    });
    simularPncp({});

    const resultado = await executar({
      hoje: new Date("2030-05-13T01:00:00Z"),
    });

    expect(await registro(resultado.coleta_id)).toMatchObject({
      janela_inicial: "20300510",
      janela_final: "20300512",
    });
  });

  test("sem nenhuma coleta terminada antes, não há de onde partir", async () => {
    await database.query({
      text: "DELETE FROM coletas WHERE id = ANY($1);",
      values: [idsDasColetasDeTeste],
    });
    idsDasColetasDeTeste.length = 0;

    await expect(executar()).rejects.toBeInstanceOf(
      coleta.ErroSemColetaAnterior,
    );
  });

  // Com a última coleta íntegra antiga, a janela fica grande demais para uma
  // rodada: a incremental não termina, não vira o novo ponto de partida e a
  // janela seguinte cresce mais. A completa desfaz o ciclo.
  test("com a última coleta terminada de mais de 2 dias, não parte dela", async () => {
    await database.query({
      text: "DELETE FROM coletas WHERE id = ANY($1);",
      values: [idsDasColetasDeTeste],
    });
    idsDasColetasDeTeste.length = 0;
    await inserirColeta({
      iniciada_em: new Date("2030-05-10T14:59:00Z"),
      finalizada_em: new Date("2030-05-10T16:00:00Z"),
    });
    const busca = simularPncp({});

    const erro = await executar().catch((e) => e);

    expect(erro).toBeInstanceOf(coleta.ErroSemColetaAnterior);
    expect(erro.message).toMatch(/há 2 dias/);
    expect(busca.porRota.atualizadas).toEqual([]);
  });
});

test("conta antes quantos registros cada modalidade tem: o tamanho do trabalho", async () => {
  const busca = simularPncp({
    6: [[itemPncp("a"), itemPncp("b")], [itemPncp("c")]],
    8: [[itemPncp("d")]],
  });

  const resultado = await executar();

  // A contagem pede 1 página de 10 de cada uma das 14 modalidades.
  const contagens = busca.porRota.atualizadas.filter(
    (consulta) => consulta.tamanhoPagina === 10,
  );

  expect(contagens.map(({ modalidade }) => modalidade)).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
  ]);
  expect(contagens.every(({ pagina }) => pagina === 1)).toBe(true);

  expect(resultado.total_registros).toBe(4);
  expect(await registro(resultado.coleta_id)).toMatchObject({
    plano: { 6: 3, 8: 1 },
    total_registros: 4,
  });
});

// Uma modalidade que falha na contagem não pode derrubar a incremental
// inteira sem deixar rastro: ela fica fora do plano, o erro é registrado
// (a coleta não fica íntegra e não serve de ponto de partida) e as demais
// modalidades são contadas e coletadas normalmente.
test("modalidade que falha na contagem é registrada e as demais seguem", async () => {
  const busca = simularFetchDoPncp({
    atualizadas: ({ modalidade, pagina }) => {
      if (modalidade === 6) {
        return { status: 500 };
      }

      if (modalidade === 8) {
        return {
          data: pagina === 1 ? [itemPncp("d")] : [],
          totalRegistros: 1,
          totalPaginas: 1,
        };
      }

      return { status: 204 };
    },
  });

  const resultado = await executar();

  // A contagem tentou as 14 modalidades, inclusive as depois da que falhou.
  const contagens = busca.porRota.atualizadas.filter(
    (consulta) => consulta.tamanhoPagina === 10,
  );

  // A que falhou aparece repetida: o cliente do PNCP repete antes de
  // desistir dela e seguir para as seguintes.
  expect([...new Set(contagens.map(({ modalidade }) => modalidade))]).toEqual([
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
  ]);

  expect(resultado).toMatchObject({
    modo: "incremental",
    novos: 1,
    erros: 1,
    proximo: null,
    restantes: 0,
    total_registros: 1,
  });

  const gravado = await registro(resultado.coleta_id);

  expect(gravado).toMatchObject({
    plano: { 8: 1 },
    total_registros: 1,
    erros: 1,
  });
  expect(gravado.finalizada_em).not.toBeNull();
  expect(gravado.detalhes_dos_erros).toEqual([
    expect.objectContaining({
      modalidade: 6,
      erro: expect.stringContaining("status 500"),
    }),
  ]);
});

test("percorre só as modalidades que têm registros, página por página", async () => {
  const busca = simularPncp({
    6: [[itemPncp("a"), itemPncp("b")], [itemPncp("c")]],
    8: [[itemPncp("d")]],
  });

  const resultado = await executar();

  expect(paginasPedidas(busca)).toEqual(["6/1", "6/2", "8/1"]);
  expect(resultado).toMatchObject({
    modo: "incremental",
    novos: 4,
    proximo: null,
    restantes: 0,
  });
  expect((await registro(resultado.coleta_id)).finalizada_em).not.toBeNull();
});

test("guarda só o que está aberto para proposta, ou o que já estava no banco", async () => {
  // Já no banco: o PNCP mudou o prazo para o passado (o edital fechou).
  simularPncp({ 6: [[itemPncp("ja-no-banco")]] });
  await executar();

  simularPncp({
    6: [
      [
        itemPncp("aberto"),
        itemPncp("vencido", { dataEncerramentoProposta: PRAZO_VENCIDO }),
        itemPncp("sem-prazo", { dataEncerramentoProposta: null }),
        itemPncp("ja-no-banco", {
          dataAtualizacaoGlobal: "2030-05-12T09:00:00",
          dataEncerramentoProposta: PRAZO_VENCIDO,
          objetoCompra: "Objeto corrigido",
        }),
      ],
    ],
  });

  const resultado = await executar();

  expect(resultado).toMatchObject({ novos: 1, atualizados: 1, ignorados: 2 });
  expect(await editaisSalvos()).toEqual([
    {
      numero_controle_pncp: PREFIXO + "aberto",
      objeto_compra: "Objeto do edital aberto",
    },
    {
      numero_controle_pncp: PREFIXO + "ja-no-banco",
      objeto_compra: "Objeto corrigido",
    },
  ]);
});

test("em lotes: continua da modalidade e da página em que parou, na mesma janela", async () => {
  const busca = simularPncp({
    6: [[itemPncp("a")], [itemPncp("b")]],
    8: [[itemPncp("c")]],
  });

  const primeiro = await executar({ limite: 1 });

  expect(primeiro).toMatchObject({
    proximo: {
      coletaId: primeiro.coleta_id,
      modalidade: 6,
      pagina: 2,
    },
    restantes: 2,
  });

  const segundo = await executar({
    proximo: primeiro.proximo,
    limite: 1,
    // Outro dia: a janela continua a gravada no começo da coleta.
    hoje: new Date("2030-05-20T15:00:00Z"),
  });

  expect(segundo).toMatchObject({
    coleta_id: primeiro.coleta_id,
    proximo: {
      coletaId: primeiro.coleta_id,
      modalidade: 8,
      pagina: 1,
    },
    restantes: 1,
  });

  const terceiro = await executar({
    proximo: segundo.proximo,
  });

  expect(terceiro).toMatchObject({
    coleta_id: primeiro.coleta_id,
    proximo: null,
    restantes: 0,
  });

  expect(paginasPedidas(busca)).toEqual(["6/1", "6/2", "8/1"]);
  // A contagem é feita uma vez só, no primeiro lote.
  expect(
    busca.porRota.atualizadas.filter((c) => c.tamanhoPagina === 10),
  ).toHaveLength(14);
  expect(
    busca.porRota.atualizadas.every(
      (consulta) => consulta.dataFinal === "20300512",
    ),
  ).toBe(true);

  expect(await registro(primeiro.coleta_id)).toMatchObject({
    novos: 3,
    paginas_coletadas: 3,
  });
  expect((await registro(primeiro.coleta_id)).finalizada_em).not.toBeNull();
});

test("o tempo do lote vale para todas as modalidades", async () => {
  simularPncp({
    6: [[itemPncp("a")]],
    8: [[itemPncp("b")]],
  });

  let agora = 0;

  const resultado = await executar({
    tempoMaximoMs: 1000,
    agora: () => agora,
    // Cada pausa entre chamadas faz o tempo andar 1 s.
    pausaMs: 1,
    esperar: async () => {
      agora += 1000;
    },
  });

  expect(resultado).toMatchObject({
    proximo: {
      coletaId: resultado.coleta_id,
      modalidade: 8,
      pagina: 1,
    },
    restantes: 1,
  });
});

test("registra as medições das chamadas ao PNCP", async () => {
  simularPncp({ 6: [[itemPncp("a")]] });

  const resultado = await executar();

  // Onda 1: 14 contagens + 1 página (sem buscar itens nem arquivos inline).
  expect(resultado).toMatchObject({
    chamadas: 15,
    recusas_429: 0,
    tempos_esgotados: 0,
  });
  expect(await registro(resultado.coleta_id)).toMatchObject({
    chamadas: 15,
    recusas_429: 0,
    tempos_esgotados: 0,
  });
});

test("funciona sem passar a função de espera, do jeito que o cron chama", async () => {
  simularPncp({
    6: [[itemPncp("a")]],
    8: [[itemPncp("b")]],
  });

  // Sem esperar: vale a espera de verdade (com pausa zero, para o teste não
  // demorar).
  const resultado = await coleta.executar({
    modo: "incremental",
    hoje: HOJE,
    pausaMs: 0,
  });

  idsDasColetasDeTeste.push(resultado.coleta_id);

  expect(resultado).toMatchObject({ novos: 2, proximo: null, restantes: 0 });
});

test("o tempo da contagem entra no tempo do lote", async () => {
  simularPncp({
    6: [[itemPncp("a")]],
    8: [[itemPncp("b")]],
  });

  let agora = 0;

  // Cada pausa entre chamadas faz o tempo andar 1 s: só a contagem das 14
  // modalidades já gasta 13 s, mais que os 10 s do lote.
  const resultado = await executar({
    tempoMaximoMs: 10_000,
    agora: () => agora,
    pausaMs: 1,
    esperar: async () => {
      agora += 1000;
    },
  });

  // Coleta a primeira página (todo lote coleta pelo menos uma) e para.
  expect(resultado).toMatchObject({
    novos: 1,
    proximo: {
      coletaId: resultado.coleta_id,
      modalidade: 8,
      pagina: 1,
    },
    restantes: 1,
  });
});
