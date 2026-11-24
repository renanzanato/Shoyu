import { execSync } from "node:child_process";
import database from "infra/database.js";
import pncp from "infra/pncp.js";
import coleta from "models/coleta.js";
import conferenciaNaOrigem from "models/conferencia-na-origem.js";
import atosDaCompra from "models/atos-da-compra.js";
import edital from "models/edital.js";
import cron from "pages/api/v1/cron/index.js";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const SEGREDO = "segredo-de-teste";
const PREFIXO = "teste-cron-";

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: `Objeto do edital ${nome}`,
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    ...campos,
  };
}

// Simula o PNCP: cada item de `paginas` é a lista de editais de uma página.
function simularPncp(paginas) {
  jest.spyOn(pncp, "buscarItens").mockResolvedValue([]);
  jest.spyOn(pncp, "buscarArquivos").mockResolvedValue([]);

  return jest
    .spyOn(pncp, "buscarPropostasAbertas")
    .mockImplementation(async ({ pagina }) => ({
      data: paginas[pagina - 1],
      totalPaginas: paginas.length,
      numeroPagina: pagina,
    }));
}

// Chama o endpoint direto, sem passar pelo servidor: assim o PNCP simulado
// acima vale para ele.
async function chamarCron({
  cabecalhos = {},
  metodo = "GET",
  consulta = {},
} = {}) {
  const resposta = { status: null, corpo: null };

  const response = {
    setHeader() {
      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      resposta.corpo = corpo;
      return response;
    },
  };

  await cron(
    { method: metodo, headers: cabecalhos, query: consulta },
    response,
  );

  return resposta;
}

function comSegredo(segredo = SEGREDO) {
  return { cabecalhos: { authorization: `Bearer ${segredo}` } };
}

async function editaisDeTeste() {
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

async function coletas() {
  const resultado = await database.query(
    "SELECT * FROM coletas ORDER BY iniciada_em;",
  );

  return resultado.rows;
}

// As coletas não têm nada que as identifique como de teste: guardamos as que
// já existiam para apagar só as que o teste criou.
let coletasDeAntes;

async function coletasNovas() {
  const idsDeAntes = coletasDeAntes.map((coleta) => coleta.id);

  return (await coletas()).filter((coleta) => !idsDeAntes.includes(coleta.id));
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });

  for (const coleta of await coletasNovas()) {
    await database.query({
      text: "DELETE FROM coletas WHERE id = $1;",
      values: [coleta.id],
    });
  }
}

const segredoOriginal = process.env.CRON_SECRET;

// Sem pausa entre as chamadas ao PNCP simulado.
process.env.COLETA_PAUSA_MS = "0";

beforeEach(async () => {
  process.env.CRON_SECRET = SEGREDO;
  coletasDeAntes = await coletas();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

afterAll(() => {
  if (segredoOriginal === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = segredoOriginal;
  }
});

describe("sem o segredo certo", () => {
  async function esperarRecusa(chamada) {
    const busca = simularPncp([[itemPncp("nao-deveria-salvar")]]);

    const resposta = await chamarCron(chamada);

    expect(resposta.status).toBe(401);
    expect(resposta.corpo).toEqual({ erro: "Não autorizado." });
    expect(busca).not.toHaveBeenCalled();
    expect(await editaisDeTeste()).toEqual([]);
    expect(await coletasNovas()).toEqual([]);
  }

  test("sem cabeçalho: 401 e não coleta nada", async () => {
    await esperarRecusa({});
  });

  test("segredo errado: 401", async () => {
    await esperarRecusa(comSegredo("segredo-errado"));
  });

  test("segredo certo sem o Bearer: 401", async () => {
    await esperarRecusa({ cabecalhos: { authorization: SEGREDO } });
  });

  test("servidor sem CRON_SECRET configurado: 401 para qualquer cabeçalho", async () => {
    delete process.env.CRON_SECRET;

    await esperarRecusa(comSegredo("undefined"));
    await esperarRecusa(comSegredo(""));
    await esperarRecusa({});
  });

  test("pelo servidor de verdade, sem cabeçalho: 401", async () => {
    const resposta = await fetch("http://localhost:3000/api/v1/cron");

    expect(resposta.status).toBe(401);
    expect(await resposta.json()).toEqual({ erro: "Não autorizado." });
  });
});

describe("com o segredo certo", () => {
  test("coleta todas as páginas, salva e conta novos, atualizados e inalterados", async () => {
    // Já estão no banco: um que não mudou e um que o PNCP atualizou depois.
    await edital.salvar(itemPncp("inalterado"));
    await edital.salvar(
      itemPncp("atualizado", {
        objetoCompra: "Objeto antigo",
        dataAtualizacaoGlobal: "2026-01-01T00:00:00",
      }),
    );

    const busca = simularPncp([
      [itemPncp("inalterado"), itemPncp("atualizado")],
      [itemPncp("novo")],
    ]);

    const resposta = await chamarCron(comSegredo());

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual({
      modo: "completa",
      novos: 1,
      atualizados: 1,
      inalterados: 1,
      ignorados: 0,
      itens: 0,
      arquivos: 0,
      erros: 0,
      duracao_ms: expect.any(Number),
      coleta_id: expect.any(String),
      proxima_modalidade: null,
      proxima_pagina: null,
      interrompida: false,
      // A completa não conta os registros antes de começar.
      total_registros: null,
      // 2 páginas e 1 consulta de itens e 1 de arquivos para cada um dos
      // 3 editais: o inalterado também ainda não tinha os detalhes.
      chamadas: 8,
      recusas_429: 0,
      tempos_esgotados: 0,
      obsoletos: 0,
      atraso_total_s: expect.any(Number),
      atraso_maximo_s: expect.any(Number),
      // Completa íntegra: marca os abertos do banco que não vieram (inclusive
      // os de fora do teste), então só o tipo importa aqui.
      sumidos: expect.any(Number),
      // Sem a IA configurada nos testes, nenhum resumo.
    });
    expect(resposta.corpo.duracao_ms).toBeGreaterThanOrEqual(0);

    expect(busca).toHaveBeenCalledTimes(2);
    expect(await editaisDeTeste()).toEqual([
      {
        numero_controle_pncp: PREFIXO + "atualizado",
        objeto_compra: "Objeto do edital atualizado",
      },
      {
        numero_controle_pncp: PREFIXO + "inalterado",
        objeto_compra: "Objeto do edital inalterado",
      },
      {
        numero_controle_pncp: PREFIXO + "novo",
        objeto_compra: "Objeto do edital novo",
      },
    ]);
  });

  test("registra a coleta na tabela coletas", async () => {
    simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    const resposta = await chamarCron(comSegredo());
    const registradas = await coletasNovas();

    expect(registradas).toHaveLength(1);
    expect(registradas[0]).toMatchObject({
      total_paginas: 2,
      paginas_coletadas: 2,
      novos: 2,
      atualizados: 0,
      inalterados: 0,
      erros: 0,
      detalhes_dos_erros: [],
      interrompida: false,
      duracao_ms: resposta.corpo.duracao_ms,
    });
    expect(registradas[0].iniciada_em).toBeInstanceOf(Date);
    expect(registradas[0].finalizada_em >= registradas[0].iniciada_em).toBe(
      true,
    );
  });

  test("edital que não salva conta como erro e não derruba a coleta", async () => {
    // Sem numeroControlePNCP o banco recusa o edital.
    simularPncp([[{ objetoCompra: "Sem número de controle" }, itemPncp("a")]]);

    const resposta = await chamarCron(comSegredo());

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({ novos: 1, erros: 1 });

    const [registrada] = await coletasNovas();

    expect(registrada.erros).toBe(1);
    expect(registrada.detalhes_dos_erros).toEqual([
      {
        pagina: 1,
        numeroControlePNCP: null,
        erro: expect.stringContaining("numero_controle_pncp"),
      },
    ]);
  });

  test("pede ao PNCP os editais com prazo até daqui a um ano", async () => {
    jest.useFakeTimers({
      now: new Date("2026-11-16T22:00:00-03:00"),
      doNotFake: ["setTimeout", "setImmediate", "nextTick"],
    });

    const busca = simularPncp([[]]);

    await chamarCron(comSegredo());

    jest.useRealTimers();

    // Às 22h de Brasília já é dia 17 em UTC: vale o dia de Brasília.
    expect(busca).toHaveBeenCalledWith({
      dataFinal: "20271116",
      pagina: 1,
      tamanhoPagina: 50,
    });
  });

  test("?limiteDePaginas=1 coleta só a primeira página", async () => {
    const busca = simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { limiteDePaginas: "1" },
    });

    expect(busca).toHaveBeenCalledTimes(1);
    expect(resposta.corpo).toMatchObject({ novos: 1, proxima_pagina: 2 });
  });

  test("coleta em lotes: as chamadas seguintes continuam a mesma coleta", async () => {
    const busca = simularPncp([
      [itemPncp("a")],
      [itemPncp("b")],
      [itemPncp("c")],
    ]);

    const primeira = await chamarCron({
      ...comSegredo(),
      consulta: { limiteDePaginas: "2" },
    });

    expect(primeira.corpo).toMatchObject({ novos: 2, proxima_pagina: 3 });

    // Enquanto há páginas por vir, a coleta fica sem finalizada_em.
    let [registrada] = await coletasNovas();

    expect(registrada.id).toBe(primeira.corpo.coleta_id);
    expect(registrada.finalizada_em).toBeNull();

    const segunda = await chamarCron({
      ...comSegredo(),
      consulta: {
        limiteDePaginas: "2",
        paginaInicial: "3",
        coletaId: primeira.corpo.coleta_id,
      },
    });

    // A resposta conta só o lote; o registro soma a coleta inteira.
    expect(segunda.corpo).toMatchObject({
      novos: 1,
      coleta_id: primeira.corpo.coleta_id,
      proxima_pagina: null,
    });
    expect(busca.mock.calls.map(([filtro]) => filtro.pagina)).toEqual([
      1, 2, 3,
    ]);

    const registradas = await coletasNovas();

    expect(registradas).toHaveLength(1);
    expect(registradas[0]).toMatchObject({
      total_paginas: 3,
      paginas_coletadas: 3,
      novos: 3,
      duracao_ms: primeira.corpo.duracao_ms + segunda.corpo.duracao_ms,
    });
    expect(registradas[0].finalizada_em).toBeInstanceOf(Date);
  });

  test("coletaId que não existe: 404", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { coletaId: "00000000-0000-4000-8000-000000000000" },
    });

    expect(resposta.status).toBe(404);
    expect(busca).not.toHaveBeenCalled();
  });

  test("paginaInicial ou coletaId inválidos: 400", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    for (const consulta of [{ paginaInicial: "0" }, { coletaId: "abc" }]) {
      const resposta = await chamarCron({ ...comSegredo(), consulta });

      expect(resposta.status).toBe(400);
    }

    expect(busca).not.toHaveBeenCalled();
  });

  test("limiteDePaginas inválido: 400", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { limiteDePaginas: "abc" },
    });

    expect(resposta.status).toBe(400);
    expect(busca).not.toHaveBeenCalled();
  });

  test("?modo=incremental e modalidade vão para a coleta", async () => {
    const executar = jest.spyOn(coleta, "executar").mockResolvedValue({
      modo: "incremental",
      proxima_modalidade: 8,
      proxima_pagina: 1,
    });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "incremental",
        modalidade: "6",
        paginaInicial: "2",
        coletaId: "00000000-0000-4000-8000-000000000000",
      },
    });

    expect(resposta.status).toBe(200);
    expect(executar).toHaveBeenCalledWith({
      modo: "incremental",
      modalidade: 6,
      paginaInicial: 2,
      coletaId: "00000000-0000-4000-8000-000000000000",
    });
    expect(resposta.corpo).toMatchObject({ proxima_modalidade: 8 });
  });

  test("modo ou modalidade inválidos: 400", async () => {
    const executar = jest.spyOn(coleta, "executar");

    for (const consulta of [
      { modo: "parcial" },
      { modalidade: "0" },
      { modalidade: "15" },
      { modalidade: "seis" },
    ]) {
      const resposta = await chamarCron({ ...comSegredo(), consulta });

      expect(resposta.status).toBe(400);
    }

    expect(executar).not.toHaveBeenCalled();
  });

  test("?modo=origem confere a fase nas plataformas de origem, não coleta o PNCP", async () => {
    const executar = jest.spyOn(coleta, "executar");
    const conferir = jest
      .spyOn(conferenciaNaOrigem, "conferir")
      .mockResolvedValue({
        conferidos: 100,
        estados: { aceitando: 90, nao_aceitando: 10 },
        restantes: 35,
      });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "origem" },
    });

    expect(resposta.status).toBe(200);
    expect(conferir).toHaveBeenCalledWith({});
    expect(executar).not.toHaveBeenCalled();
    expect(resposta.corpo).toEqual({
      modo: "origem",
      conferidos: 100,
      estados: { aceitando: 90, nao_aceitando: 10 },
      restantes: 35,
    });
  });

  test("?modo=origem&limite=20: o limite vai para a conferência", async () => {
    const conferir = jest
      .spyOn(conferenciaNaOrigem, "conferir")
      .mockResolvedValue({ conferidos: 0, estados: {}, restantes: 0 });

    await chamarCron({
      ...comSegredo(),
      consulta: { modo: "origem", limite: "20" },
    });

    expect(conferir).toHaveBeenCalledWith({ limite: 20 });
  });

  test("?modo=origem com limite inválido: 400", async () => {
    const conferir = jest.spyOn(conferenciaNaOrigem, "conferir");

    for (const limite of ["0", "-1", "dez", "1001"]) {
      const resposta = await chamarCron({
        ...comSegredo(),
        consulta: { modo: "origem", limite },
      });

      expect(resposta.status).toBe(400);
    }

    expect(conferir).not.toHaveBeenCalled();
  });

  test("?modo=atos coleta os contratos e atas atualizados no PNCP, em lotes", async () => {
    const executar = jest.spyOn(coleta, "executar");
    const coletarAtualizados = jest
      .spyOn(atosDaCompra, "coletarAtualizados")
      .mockResolvedValue({
        coleta_id: "00000000-0000-4000-8000-000000000001",
        salvos: 12,
        proxima: { tipo: "contratos", pagina: 6 },
      });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "atos",
        limiteDePaginas: "5",
        coletaId: "00000000-0000-4000-8000-000000000001",
      },
    });

    expect(resposta.status).toBe(200);
    expect(executar).not.toHaveBeenCalled();
    expect(coletarAtualizados).toHaveBeenCalledWith({
      limiteDePaginas: 5,
      coletaId: "00000000-0000-4000-8000-000000000001",
    });
    expect(resposta.corpo).toEqual({
      modo: "atos",
      coleta_id: "00000000-0000-4000-8000-000000000001",
      salvos: 12,
      proxima: { tipo: "contratos", pagina: 6 },
    });
  });

  test("?modo=atos com coletaId que não existe ou já terminou: 404", async () => {
    jest.spyOn(atosDaCompra, "coletarAtualizados").mockResolvedValue(null);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "atos",
        coletaId: "00000000-0000-4000-8000-000000000009",
      },
    });

    expect(resposta.status).toBe(404);
  });

  test("?modo=atos-antigos carrega os contratos e atas antigos dos órgãos do feed", async () => {
    const carregarOrgaos = jest
      .spyOn(atosDaCompra, "carregarOrgaos")
      .mockResolvedValue({ orgaos: 20, salvos: 41, erros: 0, restantes: 500 });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos-antigos", limite: "20" },
    });

    expect(resposta.status).toBe(200);
    expect(carregarOrgaos).toHaveBeenCalledWith({ limite: 20 });
    expect(resposta.corpo).toEqual({
      modo: "atos-antigos",
      orgaos: 20,
      salvos: 41,
      erros: 0,
      restantes: 500,
    });
  });

  test("?modo=revalidacao chama revalidarEstoque", async () => {
    const revalidarEstoque = jest
      .spyOn(coleta, "revalidarEstoque")
      .mockResolvedValue({
        modo: "revalidacao",
        candidatos: 2,
        atualizados: 1,
        inalterados: 1,
        restantes: 0,
        erros: 0,
      });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "revalidacao", limite: "10" },
    });

    expect(resposta.status).toBe(200);
    expect(revalidarEstoque).toHaveBeenCalledWith({ limite: 10 });
    expect(resposta.corpo.modo).toBe("revalidacao");
  });

  test("incremental sem coleta anterior terminada: 409, com a explicação", async () => {
    jest
      .spyOn(coleta, "executar")
      .mockRejectedValue(new coleta.ErroSemColetaAnterior());

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "incremental" },
    });

    expect(resposta.status).toBe(409);
    expect(resposta.corpo.erro).toMatch(/coleta completa/);
  });

  test("método que não é GET nem POST: 405", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    const resposta = await chamarCron({ ...comSegredo(), metodo: "DELETE" });

    expect(resposta.status).toBe(405);
    expect(busca).not.toHaveBeenCalled();
  });
});
