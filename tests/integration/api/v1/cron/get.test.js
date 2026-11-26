import { urlDeTeste } from "infra/ambiente-de-teste.js";
import database from "infra/database.js";
import coleta from "models/coleta.js";
import conferenciaNaOrigem from "models/conferencia-na-origem.js";
import edital from "models/edital.js";
import cron from "pages/api/v1/cron/index.js";
import {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} from "tests/integration/pncp-simulado.js";

const SEGREDO = "segredo-de-teste";
const PREFIXO = "teste-cron-";
const CNPJ = "00000000000192";

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2026,
    sequencialCompra: 1,
    objetoCompra: `Objeto do edital ${nome}`,
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    orgaoEntidade: { cnpj: CNPJ },
    ...campos,
  };
}

// Simula o PNCP na fronteira do `fetch`: cada item de `paginas` é a lista de
// editais de uma página. O cliente real (infra/pncp.js) executa inteiro, com
// relógio e espera determinísticos.
function simularPncp(paginas, extras = {}) {
  const relogio = injetarRelogioDoPncp();
  const simulado = simularFetchDoPncp({
    propostasAbertas: ({ pagina }) => ({
      data: paginas[pagina - 1] ?? [],
      totalPaginas: paginas.length,
      numeroPagina: pagina,
    }),
    ...extras,
  });

  return { ...simulado, relogio };
}

// Chama o endpoint direto, sem passar pelo servidor: assim o `fetch` simulado
// acima vale para ele sem pular o cliente do PNCP.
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

async function revalidacoes() {
  const resultado = await database.query(
    "SELECT * FROM revalidacoes ORDER BY iniciada_em;",
  );

  return resultado.rows;
}

// As coletas e revalidações não têm prefixo próprio: guardamos as que já
// existiam para apagar só as criadas pelo teste.
let coletasDeAntes;
let revalidacoesDeAntes;

async function coletasNovas() {
  const idsDeAntes = coletasDeAntes.map((registro) => registro.id);

  return (await coletas()).filter(
    (registro) => !idsDeAntes.includes(registro.id),
  );
}

async function revalidacoesNovas() {
  const idsDeAntes = revalidacoesDeAntes.map((registro) => registro.id);

  return (await revalidacoes()).filter(
    (registro) => !idsDeAntes.includes(registro.id),
  );
}

async function limpar() {
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM cargas_de_atos WHERE orgao_cnpj = $1;",
    values: [CNPJ],
  });
  await database.query("DELETE FROM coletas_de_atos;");
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });

  for (const registro of await coletasNovas()) {
    await database.query({
      text: "DELETE FROM coletas WHERE id = $1;",
      values: [registro.id],
    });
  }

  for (const registro of await revalidacoesNovas()) {
    await database.query({
      text: "DELETE FROM revalidacoes WHERE id = $1;",
      values: [registro.id],
    });
  }
}

const segredoOriginal = process.env.CRON_SECRET;

// Sem pausa entre as chamadas ao PNCP simulado.
process.env.COLETA_PAUSA_MS = "0";

beforeEach(async () => {
  process.env.CRON_SECRET = SEGREDO;
  coletasDeAntes = await coletas();
  revalidacoesDeAntes = await revalidacoes();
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
    expect(busca.chamadas).toHaveLength(0);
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
    const resposta = await fetch(`${urlDeTeste()}/api/v1/cron`);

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
    });
    expect(resposta.corpo.duracao_ms).toBeGreaterThanOrEqual(0);

    expect(busca.porRota.propostasAbertas).toHaveLength(2);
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

  test("completa resiste a 429 na listagem, 503 em itens e timeout em arquivos, contando tudo de ponta a ponta", async () => {
    const filaListagem = [
      { status: 429 },
      { data: [itemPncp("resiliente")], totalPaginas: 1, numeroPagina: 1 },
    ];
    const filaItens = [
      { status: 503 },
      [
        {
          numeroItem: 1,
          descricao: "Notebook corporativo",
          quantidade: 2,
          valorUnitarioEstimado: 4500,
          valorTotal: 9000,
          unidadeMedida: "UN",
          materialOuServico: "M",
        },
      ],
    ];
    let timeoutArquivos = true;

    const relogio = injetarRelogioDoPncp();
    simularFetchDoPncp({
      propostasAbertas: () => filaListagem.shift(),
      itens: () => filaItens.shift(),
      arquivos: () => {
        if (timeoutArquivos) {
          timeoutArquivos = false;
          throw Object.assign(new Error("tempo esgotado"), {
            name: "TimeoutError",
          });
        }
        return [
          {
            sequencialDocumento: 1,
            titulo: "edital.pdf",
            tipoDocumentoId: 2,
            tipoDocumentoNome: "Edital",
            url: "https://pncp.gov.br/pncp-api/v1/orgaos/00000000000192/compras/2026/1/arquivos/1",
          },
        ];
      },
    });

    const resposta = await chamarCron(comSegredo());

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "completa",
      novos: 1,
      itens: 1,
      arquivos: 1,
      erros: 0,
      // 2 listagem (429 + 200) + 2 itens (503 + 200) + 2 arquivos (timeout + 200).
      chamadas: 6,
      recusas_429: 1,
      tempos_esgotados: 1,
    });
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000, 1_000]));

    const [registrada] = await coletasNovas();

    expect(registrada).toMatchObject({
      chamadas: 6,
      recusas_429: 1,
      tempos_esgotados: 1,
      erros: 0,
    });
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
    expect(busca.porRota.propostasAbertas).toEqual([
      expect.objectContaining({
        dataFinal: "20271116",
        pagina: 1,
        tamanhoPagina: 50,
      }),
    ]);
  });

  test("?limiteDePaginas=1 coleta só a primeira página", async () => {
    const busca = simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { limiteDePaginas: "1" },
    });

    expect(busca.porRota.propostasAbertas).toHaveLength(1);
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
    expect(
      busca.porRota.propostasAbertas.map((filtro) => filtro.pagina),
    ).toEqual([1, 2, 3]);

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
    expect(busca.chamadas).toHaveLength(0);
  });

  test("paginaInicial ou coletaId inválidos: 400", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    for (const consulta of [{ paginaInicial: "0" }, { coletaId: "abc" }]) {
      const resposta = await chamarCron({ ...comSegredo(), consulta });

      expect(resposta.status).toBe(400);
    }

    expect(busca.chamadas).toHaveLength(0);
  });

  test("limiteDePaginas inválido: 400", async () => {
    const busca = simularPncp([[itemPncp("a")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { limiteDePaginas: "abc" },
    });

    expect(resposta.status).toBe(400);
    expect(busca.chamadas).toHaveLength(0);
  });

  test("?modo=incremental coleta pelo cliente do PNCP com resiliência a 429 e contagem completa", async () => {
    await database.query(`
      INSERT INTO coletas (iniciada_em, finalizada_em, modo)
      VALUES (now() - interval '1 hour', now(), 'completa');
    `);

    let recusaNaModalidade6 = true;
    const relogio = injetarRelogioDoPncp();
    simularFetchDoPncp({
      atualizadas: ({ modalidade, tamanhoPagina }) => {
        if (modalidade !== 6) return { status: 204 };

        if (tamanhoPagina === 50 && recusaNaModalidade6) {
          recusaNaModalidade6 = false;
          return { status: 429 };
        }

        return {
          data: [
            itemPncp("inc", {
              dataEncerramentoProposta: "2030-06-01T10:00:00",
            }),
          ],
          totalRegistros: 1,
          totalPaginas: 1,
        };
      },
    });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "incremental" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "incremental",
      novos: 1,
      erros: 0,
      proxima_modalidade: null,
      proxima_pagina: null,
      // 14 contagens + 2 tentativas da pág. 1 da mod. 6 (429 + 200) + itens + arquivos.
      chamadas: 18,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000]));
    expect(await editaisDeTeste()).toEqual([
      {
        numero_controle_pncp: PREFIXO + "inc",
        objeto_compra: "Objeto do edital inc",
      },
    ]);
  });

  test("?modo=incremental repassa modalidade, paginaInicial e coletaId", async () => {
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

  test("?modo=atos coleta contratos e atas atualizados pelo fetch, resistindo a 429 e 503", async () => {
    const numeroCompra = PREFIXO + "compra-atos";
    await edital.salvar(
      itemPncp("compra-atos", {
        numeroControlePNCP: numeroCompra,
        dataEncerramentoProposta: "2030-06-01T10:00:00",
      }),
    );

    const filaContratos = [
      { status: 429 },
      {
        data: [
          {
            numeroControlePNCP: `${CNPJ}-2-000001/2026`,
            numeroControlePncpCompra: numeroCompra,
            dataAssinatura: "2026-06-08",
            nomeRazaoSocialFornecedor: "FORNECEDOR CRON LTDA",
          },
        ],
        totalPaginas: 1,
      },
    ];
    const filaAtas = [
      { status: 503 },
      {
        data: [
          {
            numeroControlePNCPAta: `${numeroCompra}-000001`,
            numeroControlePNCPCompra: numeroCompra,
            dataAssinatura: "2026-06-09",
            cancelado: false,
          },
        ],
        totalPaginas: 1,
      },
    ];

    const relogio = injetarRelogioDoPncp();
    simularFetchDoPncp({
      contratosAtualizados: () => filaContratos.shift(),
      atasAtualizadas: () => filaAtas.shift(),
    });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos", limiteDePaginas: "5" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "atos",
      coleta_id: expect.any(String),
      salvos: 2,
      proxima: null,
      chamadas: 4,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000, 1_000]));

    const guardados = await database.query({
      text: "SELECT tipo FROM atos_da_compra WHERE numero_controle_pncp_compra = $1 ORDER BY tipo;",
      values: [numeroCompra],
    });
    expect(guardados.rows.map((r) => r.tipo)).toEqual(["ata", "contrato"]);
  });

  test("?modo=atos com coletaId que não existe ou já terminou: 404", async () => {
    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "atos",
        coletaId: "00000000-0000-4000-8000-000000000009",
      },
    });

    expect(resposta.status).toBe(404);
  });

  test("?modo=atos-antigos carrega contratos e atas antigos pelo fetch, resistindo a 504 e 429", async () => {
    const numeroCompra = PREFIXO + "compra-antiga";
    await edital.salvar(
      itemPncp("compra-antiga", {
        numeroControlePNCP: numeroCompra,
        modalidadeId: 6,
        anoCompra: 2026,
        sequencialCompra: 42,
        dataPublicacaoPncp: "2026-03-10T10:00:00",
        dataEncerramentoProposta: "2030-06-01T10:00:00",
      }),
    );

    const filaContratos = [
      { status: 504 },
      { status: 504 },
      {
        data: [
          {
            numeroControlePNCP: `${CNPJ}-2-000010/2026`,
            numeroControlePncpCompra: numeroCompra,
            dataAssinatura: "2026-06-01",
            nomeRazaoSocialFornecedor: "ANTIGO LTDA",
          },
        ],
        totalPaginas: 1,
      },
    ];
    const filaAtas = [
      { status: 429 },
      [
        {
          numeroControlePNCP: `${numeroCompra}-000002`,
          dataAssinatura: "2026-06-02",
          cancelado: false,
        },
      ],
    ];

    const relogio = injetarRelogioDoPncp();
    simularFetchDoPncp({
      contratosDoOrgao: ({ cnpj }) =>
        cnpj === CNPJ ? filaContratos.shift() : { status: 204 },
      atasDaCompra: ({ cnpj }) => (cnpj === CNPJ ? filaAtas.shift() : []),
    });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos-antigos", limite: "20" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "atos-antigos",
      erros: 0,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(resposta.corpo.orgaos).toBeGreaterThanOrEqual(1);
    expect(resposta.corpo.salvos).toBeGreaterThanOrEqual(2);
    expect(resposta.corpo.chamadas).toBeGreaterThanOrEqual(5);
    expect(relogio.esperas).toEqual(
      expect.arrayContaining([1_000, 2_000, 10_000]),
    );
  });

  test("?modo=revalidacao revalida pelo fetch com resiliência a 429 e grava métricas", async () => {
    const numeroCompra = PREFIXO + "revalidar";
    await edital.salvar(
      itemPncp("revalidar", {
        numeroControlePNCP: numeroCompra,
        anoCompra: 2030,
        sequencialCompra: 77,
        dataAtualizacaoGlobal: "2030-05-01T10:00:00",
        dataEncerramentoProposta: "2030-07-01T10:00:00",
        situacaoCompraId: 1,
        situacaoCompraNome: "Divulgada no PNCP",
      }),
    );
    await database.query({
      text: `
        UPDATE conferencias
        SET conferido_em = now() - interval '20 years',
            sumiu_da_listagem_em = now()
        WHERE edital_id = (SELECT id FROM editais WHERE numero_controle_pncp = $1);
      `,
      values: [numeroCompra],
    });

    const filaCompra = [
      { status: 429 },
      itemPncp("revalidar", {
        numeroControlePNCP: numeroCompra,
        anoCompra: 2030,
        sequencialCompra: 77,
        dataAtualizacaoGlobal: "2030-06-01T10:00:00",
        dataEncerramentoProposta: "2030-07-01T10:00:00",
        situacaoCompraId: 2,
        situacaoCompraNome: "Revogada",
      }),
    ];

    const relogio = injetarRelogioDoPncp();
    simularFetchDoPncp({
      compra: ({ cnpj, sequencial }) =>
        cnpj === CNPJ && sequencial === 77 ? filaCompra.shift() : null,
    });

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "revalidacao", limite: "1" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "revalidacao",
      candidatos: 1,
      atualizados: 1,
      mudaram_de_situacao: 1,
      erros: 0,
      // 2 tentativas da compra (429 + 200) + itens + arquivos.
      chamadas: 4,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000]));

    const [registrada] = await revalidacoesNovas();
    expect(registrada).toMatchObject({
      chamadas: 4,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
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
    expect(busca.chamadas).toHaveLength(0);
  });
});
