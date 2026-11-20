const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const pncp = require("../../../../infra/pncp.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");

// Cada edital tem a hora em que o Shoyu conferiu no PNCP, pela última vez,
// que ele continua como está (tabela conferencias). A busca só mostra o que
// foi conferido há pouco (models/filtro.js): dado velho não vira garantia.

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-coleta-conferencia-";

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

async function conferidoEm(nome) {
  const resultado = await database.query({
    text: `
      SELECT conferencias.conferido_em
      FROM editais
      LEFT JOIN conferencias ON conferencias.edital_id = editais.id
      WHERE editais.numero_controle_pncp = $1;
    `,
    values: [PREFIXO + nome],
  });

  return resultado.rows[0].conferido_em;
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

  return conferidoEm(nome);
}

async function inicioDaColeta(id) {
  const resultado = await database.query({
    text: "SELECT iniciada_em FROM coletas WHERE id = $1;",
    values: [id],
  });

  return resultado.rows[0].iniciada_em;
}

function haPouco(data) {
  return Date.now() - new Date(data).getTime() < 60 * 1000;
}

// Simula o PNCP. Incremental: `atualizados` são as páginas da modalidade 6
// (as outras vêm vazias). Completa: `abertos` é a listagem de abertos.
function simularPncp({ atualizados = [], abertos = [] }) {
  jest.spyOn(pncp, "buscarItens").mockResolvedValue([]);
  jest.spyOn(pncp, "buscarArquivos").mockResolvedValue([]);
  jest
    .spyOn(pncp, "buscarPropostasAbertas")
    .mockResolvedValue({ data: abertos, totalPaginas: 1 });
  jest
    .spyOn(pncp, "buscarAtualizadas")
    .mockImplementation(async ({ modalidade, pagina }) => {
      if (modalidade !== 6 || atualizados.length === 0) {
        return { data: [], totalRegistros: 0, totalPaginas: 0 };
      }

      return {
        data: atualizados[pagina - 1] ?? [],
        totalRegistros: atualizados.flat().length,
        totalPaginas: atualizados.length,
      };
    });
}

async function executar(opcoes) {
  const resultado = await coleta.executar({
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });

  idsDasColetasDeTeste.push(resultado.coleta_id);

  return resultado;
}

// A coleta anterior terminou agora há pouco: a janela da incremental começa
// hoje (dia de Brasília).
async function coletaAnteriorAgora() {
  const resultado = await database.query(`
    INSERT INTO coletas (iniciada_em, finalizada_em, modo)
    VALUES (now() - interval '1 minute', now(), 'incremental')
    RETURNING id;
  `);

  idsDasColetasDeTeste.push(resultado.rows[0].id);
}

test("edital salvo fica conferido agora", async () => {
  await edital.salvar(itemPncp("novo"));

  expect(haPouco(await conferidoEm("novo"))).toBe(true);
});

test("salvar de novo sem mudança (inalterado) também confere", async () => {
  await edital.salvar(itemPncp("inalterado"));
  const antes = await conferirHa("inalterado", "3 days");

  expect(await edital.salvar(itemPncp("inalterado"))).toBe("inalterado");

  const depois = await conferidoEm("inalterado");

  expect(depois.getTime()).toBeGreaterThan(antes.getTime());
  expect(haPouco(depois)).toBe(true);
});

describe("incremental", () => {
  test("terminou sem erro: renova a conferência de quem a janela cobre, até o início dela", async () => {
    // Conferido dentro da janela e não mudou: se tivesse mudado, viria nela.
    await edital.salvar(itemPncp("parado"));
    await conferirHa("parado", "30 seconds");
    await coletaAnteriorAgora();
    simularPncp({ atualizados: [] });

    const resultado = await executar({ modo: "incremental" });

    expect(resultado.proxima_pagina).toBeNull();
    expect(await conferidoEm("parado")).toEqual(
      await inicioDaColeta(resultado.coleta_id),
    );
  });

  test("não renova quem foi conferido antes do começo da janela", async () => {
    // A janela não cobre o que o PNCP mudou antes dela começar.
    await edital.salvar(itemPncp("antigo"));
    const antes = await conferirHa("antigo", "3 days");
    await coletaAnteriorAgora();
    simularPncp({ atualizados: [] });

    await executar({ modo: "incremental" });

    expect(await conferidoEm("antigo")).toEqual(antes);
  });

  test("ainda não terminou (falta lote): não renova nada em bloco", async () => {
    await edital.salvar(itemPncp("parado"));
    const antes = await conferirHa("parado", "30 seconds");
    await coletaAnteriorAgora();
    simularPncp({
      atualizados: [[itemPncp("pagina-1")], [itemPncp("pagina-2")]],
    });

    const resultado = await executar({
      modo: "incremental",
      limiteDePaginas: 1,
    });

    expect(resultado.proxima_pagina).not.toBeNull();
    expect(await conferidoEm("parado")).toEqual(antes);
  });

  test("terminou com erro: não renova nada em bloco", async () => {
    // Uma página que não veio pode ter a mudança de qualquer edital.
    await edital.salvar(itemPncp("parado"));
    const antes = await conferirHa("parado", "30 seconds");
    await coletaAnteriorAgora();
    simularPncp({
      atualizados: [[itemPncp("pagina-1")], [itemPncp("pagina-2")]],
    });
    const simulada = pncp.buscarAtualizadas.getMockImplementation();
    jest
      .spyOn(pncp, "buscarAtualizadas")
      .mockImplementation(async (consulta) => {
        if (consulta.tamanhoPagina === 50 && consulta.pagina === 2) {
          throw new Error("PNCP fora do ar");
        }

        return simulada(consulta);
      });

    const resultado = await executar({ modo: "incremental" });

    expect(resultado.proxima_pagina).toBeNull();
    expect(resultado.erros).toBeGreaterThan(0);
    expect(await conferidoEm("parado")).toEqual(antes);
  });
});

test("completa só confere os editais que vieram na listagem de abertos", async () => {
  // O que saiu da listagem não está mais aberto para o PNCP: não ganha
  // garantia.
  await edital.salvar(itemPncp("fora-da-listagem"));
  const antes = await conferirHa("fora-da-listagem", "3 days");
  await edital.salvar(itemPncp("na-listagem"));
  await conferirHa("na-listagem", "3 days");
  simularPncp({ abertos: [itemPncp("na-listagem")] });

  const resultado = await executar({ modo: "completa" });

  expect(resultado.proxima_pagina).toBeNull();
  expect(await conferidoEm("fora-da-listagem")).toEqual(antes);
  expect(haPouco(await conferidoEm("na-listagem"))).toBe(true);
});
