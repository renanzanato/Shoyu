const database = require("../../../../infra/database.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");
const { simularFetchDoPncp } = require("../../pncp-simulado.js");

// Reconciliação da coleta com o PNCP (issue #4): o estado dos editais fica
// certo entre coletas completas e incrementais, com lote repetido, página
// com erro, versão fora de ordem e edital reaberto.

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-coleta-reconciliacao-";

let idsDasColetasDeTeste = [];

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2030,
    sequencialCompra: 1,
    objetoCompra: `Objeto do edital ${nome}`,
    dataAtualizacaoGlobal: "2030-05-11T10:00:00",
    dataEncerramentoProposta: "2030-06-01T10:00:00",
    orgaoEntidade: { cnpj: "11111111000111" },
    situacaoCompraId: 1,
    situacaoCompraNome: "Divulgada no PNCP",
    ...campos,
  };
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

async function doBanco(nome) {
  const resultado = await database.query({
    text: `
      SELECT editais.*, conferencias.conferido_em,
        conferencias.sumiu_da_listagem_em
      FROM editais
      LEFT JOIN conferencias ON conferencias.edital_id = editais.id
      WHERE numero_controle_pncp = $1;
    `,
    values: [PREFIXO + nome],
  });

  return resultado.rows;
}

async function registroDaColeta(id) {
  const resultado = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [id],
  });

  return resultado.rows[0];
}

async function conferirHa(nome, intervalo) {
  await database.query({
    text: `
      UPDATE conferencias SET conferido_em = now() - $2::interval
      FROM editais
      WHERE editais.id = conferencias.edital_id
        AND editais.numero_controle_pncp = $1;
    `,
    values: [PREFIXO + nome, intervalo],
  });
}

// Completa: `abertos` são as páginas da listagem de abertos. Incremental:
// `atualizados` são as páginas da modalidade 6 (as outras vêm vazias).
// `falhar` responde 500 na página com esse número.
function simularPncp({ abertos = [], atualizados = [], falhar } = {}) {
  jest.restoreAllMocks();

  return simularFetchDoPncp({
    propostasAbertas: ({ pagina }) => {
      if (pagina === falhar) return { status: 500 };

      return { data: abertos[pagina - 1] ?? [], totalPaginas: abertos.length };
    },
    atualizadas: ({ modalidade, pagina, tamanhoPagina }) => {
      if (modalidade !== 6 || atualizados.length === 0) {
        return { status: 204 };
      }

      if (tamanhoPagina === 50 && pagina === falhar) {
        return { status: 500 };
      }

      return {
        data: atualizados[pagina - 1] ?? [],
        totalRegistros: atualizados.flat().length,
        totalPaginas: atualizados.length,
      };
    },
  });
}

async function executar(opcoes) {
  const resultado = await coleta.executar({
    pausaMs: 0,
    esperaInicialMs: 0,
    esperar: async () => {},
    ...opcoes,
  });

  if (!idsDasColetasDeTeste.includes(resultado.coleta_id)) {
    idsDasColetasDeTeste.push(resultado.coleta_id);
  }

  return resultado;
}

async function coletaAnteriorAgora() {
  const resultado = await database.query(`
    INSERT INTO coletas (iniciada_em, finalizada_em, modo)
    VALUES (now() - interval '1 minute', now(), 'incremental')
    RETURNING id;
  `);

  idsDasColetasDeTeste.push(resultado.rows[0].id);
}

// Data no formato do PNCP (horário de Brasília, sem fuso), `ms` atrás.
function haMs(ms) {
  return new Date(Date.now() - ms)
    .toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" })
    .replace(" ", "T");
}

describe("lotes", () => {
  test("repetir um lote não duplica editais: a segunda vez conta inalterados", async () => {
    simularPncp({
      abertos: [[itemPncp("a")], [itemPncp("b")], [itemPncp("c")]],
    });

    const primeiro = await executar({ limite: 1 });
    expect(primeiro).toMatchObject({
      novos: 1,
      proximo: { coletaId: primeiro.coleta_id, pagina: 2 },
      restantes: 2,
    });

    const segundo = await executar({
      proximo: primeiro.proximo,
      limite: 1,
    });
    expect(segundo).toMatchObject({
      novos: 1,
      proximo: { coletaId: primeiro.coleta_id, pagina: 3 },
      restantes: 1,
    });

    // O cron caiu antes de avançar o cursor: repete o mesmo lote.
    const repetido = await executar({
      proximo: primeiro.proximo,
      limite: 1,
    });
    expect(repetido).toMatchObject({
      novos: 0,
      inalterados: 1,
      proximo: { coletaId: primeiro.coleta_id, pagina: 3 },
      restantes: 1,
    });

    const ultimo = await executar({
      proximo: segundo.proximo,
    });
    expect(ultimo).toMatchObject({
      novos: 1,
      proximo: null,
      restantes: 0,
    });

    expect(await doBanco("a")).toHaveLength(1);
    expect(await doBanco("b")).toHaveLength(1);
    expect(await doBanco("c")).toHaveLength(1);

    const registro = await registroDaColeta(primeiro.coleta_id);
    expect(registro).toMatchObject({ novos: 3, inalterados: 1 });
    expect(registro.finalizada_em).not.toBeNull();
  });

  // A rodada do workflow é cortada no limite de tempo com a completa pela
  // metade. A rodada seguinte não sabe o `proximo`: continua do banco.
  test("a completa que ficou pela metade continua de onde parou", async () => {
    const busca = simularPncp({
      abertos: [[itemPncp("a")], [itemPncp("b")], [itemPncp("c")]],
    });

    const cortada = await executar({ limite: 1 });
    const seguinte = await executar({});

    expect(seguinte).toMatchObject({
      coleta_id: cortada.coleta_id,
      novos: 2,
      proximo: null,
    });
    expect(busca.porRota.propostasAbertas.map((p) => p.pagina)).toEqual([
      1, 2, 3,
    ]);

    const registro = await registroDaColeta(cortada.coleta_id);
    expect(registro).toMatchObject({ novos: 3, paginas_coletadas: 3 });
    expect(registro.finalizada_em).not.toBeNull();
  });

  test("páginas seguidas com erro não fecham a completa: a rodada seguinte continua", async () => {
    const busca = simularPncp({
      abertos: [[itemPncp("a")], [itemPncp("b")], [itemPncp("c")]],
      falhar: 2,
    });

    const interrompida = await executar({
      limite: 3,
      maximoDeFalhasSeguidas: 1,
    });

    expect(interrompida).toMatchObject({
      interrompida: true,
      proximo: null,
      novos: 1,
    });
    const aberta = await registroDaColeta(interrompida.coleta_id);
    expect(aberta.finalizada_em).toBeNull();
    expect(aberta.paginas_coletadas).toBe(1);

    const seguinte = await executar({});

    expect(seguinte).toMatchObject({
      coleta_id: interrompida.coleta_id,
      novos: 1,
      proximo: null,
    });
    // A página que falhou não é refeita: a continuação começa na seguinte.
    expect(busca.porRota.propostasAbertas.map((p) => p.pagina)).toEqual([
      1, 2, 2, 2, 2, 3,
    ]);

    const registro = await registroDaColeta(interrompida.coleta_id);
    expect(registro).toMatchObject({
      paginas_coletadas: 2,
      erros: 1,
      interrompida: false,
    });
    expect(registro.finalizada_em).not.toBeNull();
    expect(await doBanco("a")).toHaveLength(1);
    expect(await doBanco("b")).toHaveLength(0);
    expect(await doBanco("c")).toHaveLength(1);
  });

  test("a página com erro conta como percorrida ao continuar", async () => {
    const busca = simularPncp({
      abertos: [[itemPncp("a")], [itemPncp("b")], [itemPncp("c")]],
      falhar: 2,
    });

    const cortada = await executar({ limite: 2 });
    await executar({});

    // A página que falha é repetida pelo cliente do PNCP: conta só a ordem.
    const paginas = busca.porRota.propostasAbertas.map((p) => p.pagina);
    expect([...new Set(paginas)]).toEqual([1, 2, 3]);
    expect(await registroDaColeta(cortada.coleta_id)).toMatchObject({
      paginas_coletadas: 2,
      erros: 1,
    });
  });

  test("a completa pela metade de mais de 2 dias não continua: começa outra", async () => {
    simularPncp({ abertos: [[itemPncp("a")], [itemPncp("b")]] });

    const velha = await executar({ limite: 1 });
    await database.query({
      text: "UPDATE coletas SET iniciada_em = now() - interval '3 days' WHERE id = $1;",
      values: [velha.coleta_id],
    });

    const nova = await executar({});

    expect(nova.coleta_id).not.toBe(velha.coleta_id);
    expect(nova).toMatchObject({ novos: 1, inalterados: 1, proximo: null });
  });

  test("lote fora de ordem: a versão mais velha não sobrescreve a mais nova", async () => {
    await edital.salvar(itemPncp("editado"));
    await coletaAnteriorAgora();
    // A página 1 traz a retificação; a página 2, a versão anterior (o PNCP
    // reordenou a listagem entre uma página e outra).
    simularPncp({
      atualizados: [
        [
          itemPncp("editado", {
            objetoCompra: "Retificado",
            dataAtualizacaoGlobal: "2030-05-12T10:00:00",
          }),
        ],
        [itemPncp("editado")],
      ],
    });

    const resultado = await executar({ modo: "incremental" });

    expect(resultado).toMatchObject({ atualizados: 1, obsoletos: 1 });
    const [salvo] = await doBanco("editado");
    expect(salvo.objeto_compra).toBe("Retificado");
    expect((await registroDaColeta(resultado.coleta_id)).obsoletos).toBe(1);
  });
});

describe("incremental atualiza editais já conhecidos", () => {
  test.each([
    ["suspensão", { situacaoCompraId: 4, situacaoCompraNome: "Suspensa" }],
    ["anulação", { situacaoCompraId: 3, situacaoCompraNome: "Anulada" }],
    ["revogação", { situacaoCompraId: 2, situacaoCompraNome: "Revogada" }],
    [
      "retificação de prazo",
      { dataEncerramentoProposta: "2030-08-15T10:00:00" },
    ],
  ])("%s", async (_, mudanca) => {
    await edital.salvar(itemPncp("conhecido"));
    await coletaAnteriorAgora();
    const novo = itemPncp("conhecido", {
      ...mudanca,
      dataAtualizacaoGlobal: "2030-05-20T10:00:00",
    });
    simularPncp({ atualizados: [[novo]] });

    const resultado = await executar({ modo: "incremental" });

    expect(resultado).toMatchObject({ atualizados: 1, ignorados: 0 });
    const [salvo] = await doBanco("conhecido");
    expect(salvo.dados_pncp).toEqual(novo);
    expect(salvo.situacao_compra_id).toBe(novo.situacaoCompraId);
  });

  test("reabertura: edital encerrado no banco volta a aceitar proposta", async () => {
    await edital.salvar(
      itemPncp("reaberto", { dataEncerramentoProposta: "2020-01-10T10:00:00" }),
    );
    await coletaAnteriorAgora();
    simularPncp({
      atualizados: [
        [
          itemPncp("reaberto", {
            dataEncerramentoProposta: "2030-09-01T10:00:00",
            dataAtualizacaoGlobal: "2030-05-20T10:00:00",
          }),
        ],
      ],
    });

    const resultado = await executar({ modo: "incremental" });

    expect(resultado.atualizados).toBe(1);
    const [salvo] = await doBanco("reaberto");
    expect(
      edital.situacaoDoPrazo({
        dataEncerramentoProposta: salvo.data_encerramento_proposta,
      }),
    ).not.toBe("encerrado");
  });

  test("registra o atraso entre o PNCP atualizar e a coleta trazer", async () => {
    await edital.salvar(
      itemPncp("atrasado", { dataAtualizacaoGlobal: haMs(48 * 3600 * 1000) }),
    );
    await coletaAnteriorAgora();
    simularPncp({
      atualizados: [
        [itemPncp("atrasado", { dataAtualizacaoGlobal: haMs(3600 * 1000) })],
      ],
    });

    const resultado = await executar({ modo: "incremental" });

    // Uma hora, com folga para o tempo do teste.
    expect(resultado.atraso_maximo_s).toBeGreaterThanOrEqual(3600);
    expect(resultado.atraso_maximo_s).toBeLessThan(3600 + 60);

    const registro = await registroDaColeta(resultado.coleta_id);
    expect(registro.atraso_maximo_s).toBe(resultado.atraso_maximo_s);
    expect(Number(registro.atraso_total_s)).toBe(resultado.atraso_total_s);
  });
});

// A listagem de abertos só traz prazo até daqui a um ano (dataFinal da
// coleta completa): os editais destes testes fecham daqui a 30 dias.
function aberto(nome) {
  return itemPncp(nome, {
    dataEncerramentoProposta: haMs(-30 * 24 * 3600 * 1000),
  });
}

describe("sumiço da listagem de abertos", () => {
  test("completa íntegra: marca quem estava aberto e não veio", async () => {
    await edital.salvar(aberto("sumiu"));
    await conferirHa("sumiu", "1 hour");
    simularPncp({ abertos: [[aberto("veio")]] });

    const resultado = await executar({ modo: "completa" });

    expect(resultado.sumidos).toBeGreaterThanOrEqual(1);
    expect((await registroDaColeta(resultado.coleta_id)).sumidos).toBe(
      resultado.sumidos,
    );
    expect((await doBanco("sumiu"))[0].sumiu_da_listagem_em).not.toBeNull();
    expect((await doBanco("veio"))[0].sumiu_da_listagem_em).toBeNull();
  });

  test("completa com página com erro: não afirma sumiço de ninguém", async () => {
    await edital.salvar(aberto("talvez"));
    await conferirHa("talvez", "1 hour");
    simularPncp({ abertos: [[aberto("veio")], []], falhar: 2 });

    const resultado = await executar({ modo: "completa" });

    expect(resultado.erros).toBeGreaterThan(0);
    expect(resultado.sumidos).toBeNull();
    expect((await registroDaColeta(resultado.coleta_id)).sumidos).toBeNull();
    expect((await doBanco("talvez"))[0].sumiu_da_listagem_em).toBeNull();
  });

  test("completa ainda em lotes: só marca quando termina", async () => {
    await edital.salvar(aberto("sumiu"));
    await conferirHa("sumiu", "1 hour");
    simularPncp({ abertos: [[aberto("veio")], [aberto("veio-2")]] });

    const primeiro = await executar({ limite: 1 });
    expect(primeiro).toMatchObject({
      sumidos: null,
      proximo: { coletaId: primeiro.coleta_id, pagina: 2 },
      restantes: 1,
    });
    expect((await doBanco("sumiu"))[0].sumiu_da_listagem_em).toBeNull();

    const ultimo = await executar({
      proximo: primeiro.proximo,
    });
    expect(ultimo.sumidos).toBeGreaterThanOrEqual(1);
    expect(ultimo).toMatchObject({ proximo: null, restantes: 0 });
    expect((await doBanco("sumiu"))[0].sumiu_da_listagem_em).not.toBeNull();
  });

  test("voltar na listagem desmarca o sumiço", async () => {
    await edital.salvar(aberto("voltou"));
    await conferirHa("voltou", "1 hour");
    simularPncp({ abertos: [[]] });
    await executar({ modo: "completa" });
    expect((await doBanco("voltou"))[0].sumiu_da_listagem_em).not.toBeNull();

    jest.restoreAllMocks();
    simularPncp({ abertos: [[aberto("voltou")]] });
    await executar({ modo: "completa" });

    expect((await doBanco("voltou"))[0].sumiu_da_listagem_em).toBeNull();
  });

  test("incremental íntegra não renova em bloco a conferência de quem sumiu", async () => {
    await edital.salvar(aberto("sumido"));
    await conferirHa("sumido", "30 seconds");
    await database.query({
      text: `
        UPDATE conferencias SET sumiu_da_listagem_em = now()
        FROM editais
        WHERE editais.id = conferencias.edital_id
          AND editais.numero_controle_pncp = $1;
      `,
      values: [PREFIXO + "sumido"],
    });
    const [antes] = await doBanco("sumido");
    await coletaAnteriorAgora();
    simularPncp({ atualizados: [] });

    await executar({ modo: "incremental" });

    const [depois] = await doBanco("sumido");
    expect(depois.conferido_em).toEqual(antes.conferido_em);
  });
});
