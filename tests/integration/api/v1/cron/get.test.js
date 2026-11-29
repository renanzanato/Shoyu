import fs from "node:fs";
import path from "node:path";
import { urlDeTeste } from "tests/ambiente.js";
import database from "infra/database.js";
import origem from "infra/origem.js";
import { rodadaDaHora } from "infra/scripts/agendar-coletas.js";
import {
  buscarStatusDe,
  conferirAlertas,
} from "infra/scripts/conferir-qualidade.js";
import { dispararColeta } from "infra/scripts/disparar-coleta.js";
import coleta from "models/coleta.js";
import catalogo from "models/catalogo.js";
import edital from "models/edital.js";
import cron from "pages/api/v1/cron/index.js";
import {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} from "tests/integration/pncp-simulado.js";

const SEGREDO = "segredo-de-teste";
const PREFIXO = "teste-cron-";
const CNPJ = "00000000000192";
const OUTRO_CNPJ = "00000000000273";
const EMPRESA_ACOMPANHADA_CNPJ = "ZZCRONACOMP080";
const EMPRESA_RECENTE_CNPJ = "ZZCRONRECEN019";
const EMPRESA_ANTIGA_CNPJ = "ZZCRONANTIG052";
const USUARIO_TELEFONE = "+5500000000938";
const LINK_COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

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
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [USUARIO_TELEFONE],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [
      [EMPRESA_ACOMPANHADA_CNPJ, EMPRESA_RECENTE_CNPJ, EMPRESA_ANTIGA_CNPJ],
    ],
  });
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM cargas_de_atos WHERE orgao_cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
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
      proximo: null,
      restantes: 0,
      interrompida: false,
      // A completa não conta os registros antes de começar.
      total_registros: null,
      // Onda 1 de presença: só percorre as 2 páginas da listagem, sem buscar
      // itens e arquivos por edital.
      chamadas: 2,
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
    expect(busca.porRota.itens).toHaveLength(0);
    expect(busca.porRota.arquivos).toHaveLength(0);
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

  test("duas ondas resistem a 429 na listagem (Onda 1) e a 503 em itens e timeout em arquivos (Onda 2), contando tudo de ponta a ponta", async () => {
    const filaListagem = [
      { status: 429 },
      {
        data: [
          itemPncp("resiliente", {
            modalidadeId: 6,
            dataEncerramentoProposta: "2030-06-01T10:00:00",
            linkSistemaOrigem: LINK_COMPRAS_GOV,
          }),
        ],
        totalPaginas: 1,
        numeroPagina: 1,
      },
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
    const simulado = simularFetchDoPncp({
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

    const onda1 = await chamarCron(comSegredo());

    expect(onda1.status).toBe(200);
    expect(onda1.corpo).toMatchObject({
      modo: "completa",
      novos: 1,
      itens: 0,
      arquivos: 0,
      erros: 0,
      // 2 tentativas na listagem (429 + 200), sem itens nem arquivos.
      chamadas: 2,
      recusas_429: 1,
      tempos_esgotados: 0,
    });
    expect(simulado.porRota.itens).toHaveLength(0);
    expect(simulado.porRota.arquivos).toHaveLength(0);
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000]));

    const [registrada] = await coletasNovas();

    expect(registrada).toMatchObject({
      chamadas: 2,
      recusas_429: 1,
      tempos_esgotados: 0,
      erros: 0,
    });

    // Onda 2: hidrata itens (503 + 200) e arquivos (timeout + 200) no Pregão do Compras.gov.br.
    const onda2 = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "10" },
    });

    expect(onda2.status).toBe(200);
    expect(onda2.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 1,
      itens: 1,
      arquivos: 1,
      arquivos_adiados: 0,
      erros: 0,
      // 2 itens (503 + 200) + 2 arquivos (timeout + 200).
      chamadas: 4,
      recusas_429: 0,
      tempos_esgotados: 1,
      proximo: null,
      restantes: 0,
    });
    expect(relogio.esperas).toEqual(expect.arrayContaining([10_000, 1_000]));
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
      // A qualidade não é mais gravada prematuramente ao fim de coleta.executar.
      qualidade: null,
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

  test("?limite=1 coleta só a primeira página e devolve proximo + restantes", async () => {
    const busca = simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { limite: "1" },
    });

    expect(resposta.status).toBe(200);
    expect(busca.porRota.propostasAbertas).toHaveLength(1);
    expect(resposta.corpo).toMatchObject({
      modo: "completa",
      novos: 1,
      proximo: expect.any(String),
      restantes: 1,
    });
  });

  test("coleta em lotes: proximo opaco continua a mesma coleta até zerar restantes", async () => {
    const busca = simularPncp([
      [itemPncp("a")],
      [itemPncp("b")],
      [itemPncp("c")],
    ]);

    const primeira = await chamarCron({
      ...comSegredo(),
      consulta: { limite: "2" },
    });

    expect(primeira.status).toBe(200);
    expect(primeira.corpo).toMatchObject({
      modo: "completa",
      novos: 2,
      proximo: expect.any(String),
      restantes: 1,
    });

    // Enquanto há páginas por vir, a coleta fica sem finalizada_em.
    let [registrada] = await coletasNovas();

    expect(registrada.id).toBe(primeira.corpo.coleta_id);
    expect(registrada.finalizada_em).toBeNull();

    const segunda = await chamarCron({
      ...comSegredo(),
      consulta: {
        limite: "2",
        proximo: primeira.corpo.proximo,
      },
    });

    // A resposta conta só o lote; o registro soma a coleta inteira.
    expect(segunda.status).toBe(200);
    expect(segunda.corpo).toMatchObject({
      modo: "completa",
      novos: 1,
      coleta_id: primeira.corpo.coleta_id,
      proximo: null,
      restantes: 0,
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

  test("proximo apontando para coleta removida do banco: 404", async () => {
    const busca = simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    const primeira = await chamarCron({
      ...comSegredo(),
      consulta: { limite: "1" },
    });
    await database.query({
      text: "DELETE FROM coletas WHERE id = $1;",
      values: [primeira.corpo.coleta_id],
    });

    const chamadasAntes = busca.chamadas.length;
    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { proximo: primeira.corpo.proximo },
    });

    expect(resposta.status).toBe(404);
    expect(busca.chamadas).toHaveLength(chamadasAntes);
  });

  test("validação unificada: modo, limite, proximo, horas e parâmetros antigos inválidos retornam 400", async () => {
    const busca = simularPncp([[itemPncp("a")], [itemPncp("b")]]);

    // Gera um proximo real de "completa" para testar incompatibilidade de modo.
    const loteCompleta = await chamarCron({
      ...comSegredo(),
      consulta: { limite: "1" },
    });
    const chamadasAntes = busca.chamadas.length;

    const consultasInvalidas = [
      { modo: "parcial" },
      { modo: ["completa", "atos"] },
      { limite: "0" },
      { limite: "-1" },
      { limite: "abc" },
      { limite: "1001" },
      { modo: "origem", limite: "1001" },
      { modo: "detalhes", limite: "1001" },
      { modo: "atos", limite: "0" },
      { limite: ["1", "2"] },
      { proximo: "" },
      { proximo: "invalido" },
      { proximo: "!!!" },
      { proximo: ["a", "b"] },
      { modo: "origem", proximo: loteCompleta.corpo.proximo },
      { modo: "detalhes", proximo: loteCompleta.corpo.proximo },
      { modo: "incremental", proximo: loteCompleta.corpo.proximo },
      { modo: "revalidacao", horas: "0" },
      { modo: "revalidacao", horas: "169" },
      { modo: "revalidacao", horas: "dez" },
      { modo: "completa", horas: "3" },
      { modo: "detalhes", horas: "3" },
      { modo: "origem", horas: "3" },
      { modo: "qualidade", horas: "3" },
      { modo: "qualidade", limite: "0" },
      { modo: "qualidade", limite: "1001" },
      { modo: "qualidade", proximo: loteCompleta.corpo.proximo },
      { modo: "qualidade", coletaId: "" },
      { modo: "qualidade", coletaId: "nao-e-uuid" },
      {
        modo: "qualidade",
        coletaId: [
          "00000000-0000-4000-8000-000000000001",
          "00000000-0000-4000-8000-000000000002",
        ],
      },
      {
        modo: "incremental",
        coletaId: "00000000-0000-4000-8000-000000000000",
      },
      { modo: "origem", coletaId: "00000000-0000-4000-8000-000000000000" },
      { limiteDePaginas: "1" },
      { paginaInicial: "2" },
      { coletaId: "00000000-0000-4000-8000-000000000000" },
      { modalidade: "6" },
    ];

    for (const consulta of consultasInvalidas) {
      const resposta = await chamarCron({ ...comSegredo(), consulta });

      expect({ consulta, status: resposta.status }).toEqual({
        consulta,
        status: 400,
      });
    }

    expect(busca.chamadas).toHaveLength(chamadasAntes);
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
      proximo: null,
      restantes: 0,
      // 14 contagens + 2 tentativas da pág. 1 da mod. 6 (429 + 200), sem itens nem arquivos.
      chamadas: 16,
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

  test("?modo=incremental em lotes continua entre modalidades usando apenas proximo", async () => {
    await database.query(`
      INSERT INTO coletas (iniciada_em, finalizada_em, modo)
      VALUES (now() - interval '1 hour', now(), 'completa');
    `);

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      atualizadas: ({ modalidade, pagina }) => {
        const paginasPorModalidade = {
          6: [
            [
              itemPncp("inc-6-1", {
                dataEncerramentoProposta: "2030-06-01T10:00:00",
              }),
            ],
            [
              itemPncp("inc-6-2", {
                dataEncerramentoProposta: "2030-06-01T10:00:00",
              }),
            ],
          ],
          8: [
            [
              itemPncp("inc-8-1", {
                dataEncerramentoProposta: "2030-06-01T10:00:00",
              }),
            ],
          ],
        };
        const paginas = paginasPorModalidade[modalidade] ?? [];

        if (paginas.length === 0) return { status: 204 };

        return {
          data: paginas[pagina - 1] ?? [],
          totalRegistros: paginas.flat().length,
          totalPaginas: paginas.length,
        };
      },
    });

    const primeiro = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "incremental", limite: "1" },
    });
    expect(primeiro.status).toBe(200);
    expect(primeiro.corpo).toMatchObject({
      modo: "incremental",
      novos: 1,
      proximo: expect.any(String),
      restantes: 2,
    });

    const segundo = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "incremental",
        limite: "1",
        proximo: primeiro.corpo.proximo,
      },
    });
    expect(segundo.status).toBe(200);
    expect(segundo.corpo).toMatchObject({
      modo: "incremental",
      coleta_id: primeiro.corpo.coleta_id,
      novos: 1,
      proximo: expect.any(String),
      restantes: 1,
    });

    const terceiro = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "incremental",
        limite: "1",
        proximo: segundo.corpo.proximo,
      },
    });
    expect(terceiro.status).toBe(200);
    expect(terceiro.corpo).toMatchObject({
      modo: "incremental",
      coleta_id: primeiro.corpo.coleta_id,
      novos: 1,
      proximo: null,
      restantes: 0,
    });
  });

  test("?modo=origem confere na origem em lotes pelo contrato proximo + restantes", async () => {
    const htmlPcp = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../fixtures/origem/pcp-recebendo-propostas.html",
      ),
      "utf8",
    );
    const link1 =
      "https://www.portaldecompraspublicas.com.br/processos/MG/cron-1";
    const link2 =
      "https://www.portaldecompraspublicas.com.br/processos/MG/cron-2";

    await edital.salvar(
      itemPncp("origem-1", {
        dataEncerramentoProposta: "2030-06-01T10:00:00",
        linkSistemaOrigem: link1,
      }),
    );
    await edital.salvar(
      itemPncp("origem-2", {
        dataEncerramentoProposta: "2030-06-02T10:00:00",
        linkSistemaOrigem: link2,
      }),
    );

    const executar = jest.spyOn(coleta, "executar");
    jest.spyOn(origem, "baixar").mockImplementation(async (url) => ({
      html: htmlPcp,
      urlFinal: url,
    }));

    const primeiro = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "origem", limite: "1" },
    });

    expect(primeiro.status).toBe(200);
    expect(executar).not.toHaveBeenCalled();
    expect(primeiro.corpo).toMatchObject({
      modo: "origem",
      conferidos: 1,
      estados: { aceitando: 1 },
      proximo: expect.any(String),
      restantes: 1,
    });

    const segundo = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "origem",
        limite: "1",
        proximo: primeiro.corpo.proximo,
      },
    });

    expect(segundo.status).toBe(200);
    expect(segundo.corpo).toMatchObject({
      modo: "origem",
      conferidos: 1,
      estados: { aceitando: 1 },
      proximo: null,
      restantes: 0,
    });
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
      consulta: { modo: "atos", limite: "5" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "atos",
      coleta_id: expect.any(String),
      salvos: 2,
      proximo: null,
      restantes: 0,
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

  test("?modo=atos em lotes continua pelo proximo e retorna 404 se coleta já finalizou", async () => {
    const numeroCompra = PREFIXO + "compra-atos-lotes";
    await edital.salvar(
      itemPncp("compra-atos-lotes", {
        numeroControlePNCP: numeroCompra,
        dataEncerramentoProposta: "2030-06-01T10:00:00",
      }),
    );

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      contratosAtualizados: ({ pagina }) => ({
        data: [
          {
            numeroControlePNCP: `${CNPJ}-2-00010${pagina}/2026`,
            numeroControlePncpCompra: numeroCompra,
            dataAssinatura: "2026-06-08",
            nomeRazaoSocialFornecedor: "FORNECEDOR LTDA",
          },
        ],
        totalPaginas: 2,
      }),
      atasAtualizadas: () => ({
        data: [
          {
            numeroControlePNCPAta: `${numeroCompra}-000101`,
            numeroControlePNCPCompra: numeroCompra,
            dataAssinatura: "2026-06-09",
            cancelado: false,
          },
        ],
        totalPaginas: 1,
      }),
    });

    const primeiro = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos", limite: "1" },
    });
    expect(primeiro.status).toBe(200);
    expect(primeiro.corpo).toMatchObject({
      modo: "atos",
      salvos: 1,
      proximo: expect.any(String),
      restantes: null,
    });

    const segundo = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos", limite: "2", proximo: primeiro.corpo.proximo },
    });
    expect(segundo.status).toBe(200);
    expect(segundo.corpo).toMatchObject({
      modo: "atos",
      coleta_id: primeiro.corpo.coleta_id,
      salvos: 2,
      proximo: null,
      restantes: 0,
    });

    // Reutilizar o proximo depois de finalizada: 404.
    const repetida = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "atos", proximo: primeiro.corpo.proximo },
    });
    expect(repetida.status).toBe(404);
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
      proximo: null,
      restantes: 0,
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
      proximo: null,
      restantes: 0,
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

  test("?modo=qualidade registra o retrato na coleta informada (ou última concluída), é idempotente e retorna 404 se inexistente", async () => {
    simularPncp([
      [itemPncp("qual-1", { dataEncerramentoProposta: "2030-06-01T10:00:00" })],
    ]);

    const coletaResp = await chamarCron(comSegredo());
    expect(coletaResp.status).toBe(200);

    const coletaId = coletaResp.corpo.coleta_id;
    const antes = await database.query({
      text: "SELECT qualidade FROM coletas WHERE id = $1;",
      values: [coletaId],
    });
    expect(antes.rows[0].qualidade).toBeNull();

    // Registro explícito por coletaId sob o contrato uniforme de lote.
    const primeira = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "qualidade", coletaId },
    });
    expect(primeira.status).toBe(200);
    expect(primeira.corpo).toMatchObject({
      modo: "qualidade",
      coleta_id: coletaId,
      no_feed: expect.any(Number),
      confirmados: expect.any(Number),
      divergencias: expect.any(Number),
      duracao_ms: expect.any(Number),
      indicadores: expect.objectContaining({
        medidoEm: expect.any(String),
        coleta: expect.any(Object),
        exclusoes: expect.any(Object),
        origem: expect.any(Object),
        cobertura: expect.any(Array),
      }),
      proximo: null,
      restantes: 0,
    });

    const gravada = await database.query({
      text: "SELECT qualidade FROM coletas WHERE id = $1;",
      values: [coletaId],
    });
    expect(gravada.rows[0].qualidade).toEqual(primeira.corpo.indicadores);

    // Idempotente: chamar novamente (inclusive sem coletaId) atualiza a última concluída com 200.
    const segunda = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "qualidade" },
    });
    expect(segunda.status).toBe(200);
    expect(segunda.corpo).toMatchObject({
      modo: "qualidade",
      coleta_id: coletaId,
      proximo: null,
      restantes: 0,
    });

    // coletaId inexistente (UUID válido): 404.
    const ausente = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "qualidade",
        coletaId: "00000000-0000-4000-8000-000000000000",
      },
    });
    expect(ausente.status).toBe(404);
    expect(ausente.corpo).toEqual({ erro: "Coleta não encontrada." });
  });

  test("?modo=qualidade sem coletaId retorna 404 quando não há coleta concluída", async () => {
    const backup = await database.query("SELECT * FROM coletas;");

    // Garante banco sem coletas concluídas apenas neste teste (restaurado no finally).
    await database.query("DELETE FROM coletas;");

    try {
      await database.query("INSERT INTO coletas (modo) VALUES ('completa');");

      const resposta = await chamarCron({
        ...comSegredo(),
        consulta: { modo: "qualidade" },
      });

      expect(resposta.status).toBe(404);
      expect(resposta.corpo).toEqual({ erro: "Coleta não encontrada." });
    } finally {
      await database.query("DELETE FROM coletas;");

      for (const linha of backup.rows) {
        await database.query({
          text: `
            INSERT INTO coletas (
              id, iniciada_em, finalizada_em, duracao_ms, total_paginas,
              paginas_coletadas, novos, atualizados, inalterados, erros,
              detalhes_dos_erros, interrompida, itens, arquivos, modo,
              data_inicial, data_final, plano, total_registros, ignorados,
              chamadas, recusas_429, tempos_esgotados, obsoletos, sumidos,
              atraso_total_s, atraso_maximo_s, qualidade
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
              $21, $22, $23, $24, $25, $26, $27, $28
            );
          `,
          values: [
            linha.id,
            linha.iniciada_em,
            linha.finalizada_em,
            linha.duracao_ms,
            linha.total_paginas,
            linha.paginas_coletadas,
            linha.novos,
            linha.atualizados,
            linha.inalterados,
            linha.erros,
            JSON.stringify(linha.detalhes_dos_erros ?? []),
            linha.interrompida,
            linha.itens,
            linha.arquivos,
            linha.modo,
            linha.data_inicial,
            linha.data_final,
            linha.plano ? JSON.stringify(linha.plano) : null,
            linha.total_registros,
            linha.ignorados,
            linha.chamadas,
            linha.recusas_429,
            linha.tempos_esgotados,
            linha.obsoletos,
            linha.sumidos,
            linha.atraso_total_s,
            linha.atraso_maximo_s,
            linha.qualidade ? JSON.stringify(linha.qualidade) : null,
          ],
        });
      }
    }
  });
});

// Adapta o handler Next.js de /api/v1/cron à interface de `fetch`, permitindo
// testar o disparador e o agendador no mesmo processo do endpoint e do banco
// real de testes (enquanto o fetch global simula o PNCP).
function criarFetchDoCronEmProcesso() {
  const chamadas = [];

  const fetchDoCron = async (urlTexto, opcoes = {}) => {
    const url = new URL(urlTexto);
    const consulta = {};

    for (const [chave, valor] of url.searchParams.entries()) {
      if (Object.hasOwn(consulta, chave)) {
        consulta[chave] = [].concat(consulta[chave], valor);
      } else {
        consulta[chave] = valor;
      }
    }

    const cabecalhos = {};

    for (const [chave, valor] of Object.entries(opcoes.headers ?? {})) {
      cabecalhos[chave.toLowerCase()] = valor;
    }

    const resposta = await chamarCron({
      metodo: opcoes.method ?? "GET",
      cabecalhos,
      consulta,
    });

    chamadas.push({
      url: urlTexto,
      modo: consulta.modo ?? "completa",
      status: resposta.status,
      corpo: resposta.corpo,
    });

    return {
      ok: resposta.status >= 200 && resposta.status < 300,
      status: resposta.status,
      json: async () => resposta.corpo,
      text: async () => JSON.stringify(resposta.corpo),
    };
  };

  return { fetch: fetchDoCron, chamadas };
}

describe("orquestrador integrado ao endpoint /api/v1/cron em processo", () => {
  const URL_EM_PROCESSO = "http://cron.interno/api/v1/cron";

  test("dispararColeta drena todos os modos em múltiplos lotes pelo contrato proximo + restantes", async () => {
    const htmlPcp = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../fixtures/origem/pcp-recebendo-propostas.html",
      ),
      "utf8",
    );
    const link1 =
      "https://www.portaldecompraspublicas.com.br/processos/MG/integ-1";
    const link2 =
      "https://www.portaldecompraspublicas.com.br/processos/MG/integ-2";

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      propostasAbertas: ({ pagina }) => {
        const paginas = [
          [
            itemPncp("orq-1", {
              modalidadeId: 6,
              dataEncerramentoProposta: "2030-06-01T10:00:00",
              linkSistemaOrigem: link1,
              orgaoEntidade: { cnpj: CNPJ },
            }),
          ],
          [
            itemPncp("orq-2", {
              modalidadeId: 6,
              dataEncerramentoProposta: "2030-06-02T10:00:00",
              linkSistemaOrigem: link2,
              orgaoEntidade: { cnpj: OUTRO_CNPJ },
            }),
          ],
          [
            itemPncp("orq-3", {
              modalidadeId: 6,
              dataEncerramentoProposta: "2030-06-03T10:00:00",
              orgaoEntidade: { cnpj: CNPJ },
            }),
          ],
        ];

        return {
          data: paginas[pagina - 1] ?? [],
          totalPaginas: paginas.length,
          numeroPagina: pagina,
        };
      },
      atualizadas: ({ modalidade, pagina }) => {
        const porModalidade = {
          6: [
            [
              itemPncp("orq-inc-1", {
                dataEncerramentoProposta: "2030-06-04T10:00:00",
              }),
            ],
          ],
          8: [
            [
              itemPncp("orq-inc-2", {
                dataEncerramentoProposta: "2030-06-05T10:00:00",
              }),
            ],
          ],
        };
        const paginas = porModalidade[modalidade] ?? [];

        if (paginas.length === 0) return { status: 204 };

        return {
          data: paginas[pagina - 1] ?? [],
          totalRegistros: paginas.flat().length,
          totalPaginas: paginas.length,
        };
      },
      contratosAtualizados: ({ pagina }) => ({
        data: [
          {
            numeroControlePNCP: `${CNPJ}-2-00020${pagina}/2026`,
            numeroControlePncpCompra: PREFIXO + "orq-1",
            dataAssinatura: "2026-06-08",
            nomeRazaoSocialFornecedor: "FORNECEDOR ORQ LTDA",
          },
        ],
        totalPaginas: 2,
      }),
      atasAtualizadas: ({ pagina }) => ({
        data: [
          {
            numeroControlePNCPAta: `${PREFIXO}orq-2-00020${pagina}`,
            numeroControlePNCPCompra: PREFIXO + "orq-2",
            dataAssinatura: "2026-06-09",
            cancelado: false,
          },
        ],
        totalPaginas: 2,
      }),
      contratosDoOrgao: () => ({ status: 204 }),
      atasDaCompra: () => [],
      compra: ({ cnpj, sequencial }) =>
        itemPncp(cnpj === CNPJ ? "orq-1" : "orq-2", {
          sequencialCompra: sequencial,
          dataAtualizacaoGlobal: "2026-10-01T10:00:00",
          dataEncerramentoProposta: "2030-06-01T10:00:00",
          linkSistemaOrigem: cnpj === CNPJ ? link1 : link2,
          orgaoEntidade: { cnpj },
        }),
    });

    jest.spyOn(origem, "baixar").mockImplementation(async (url) => ({
      html: htmlPcp,
      urlFinal: url,
    }));

    const ponte = criarFetchDoCronEmProcesso();
    const chamar = (modo, limite, extras = {}) =>
      dispararColeta({
        url: URL_EM_PROCESSO,
        segredo: SEGREDO,
        modo,
        limite,
        ...extras,
        fetch: ponte.fetch,
        esperar: async () => {},
        avisar: () => {},
      });

    // 1. completa (3 páginas com limite 2 -> 2 lotes)
    const completa = await chamar("completa", 2);
    expect(completa).toMatchObject({
      chamadas: 2,
      novos: 3,
      erros: 0,
      restantes: 0,
    });

    // 2. incremental (2 modalidades com limite 1 -> 2 lotes)
    const incremental = await chamar("incremental", 1);
    expect(incremental).toMatchObject({
      chamadas: 2,
      novos: 2,
      erros: 0,
      restantes: 0,
    });

    // 3. atos (2 pág. contratos + 2 pág. atas com limite 1 -> 4 lotes)
    const atos = await chamar("atos", 1);
    expect(atos).toMatchObject({
      chamadas: 4,
      salvos: 4,
      restantes: 0,
    });

    // 4. atos-antigos (2 órgãos com limite 1 -> 2 lotes)
    const atosAntigos = await chamar("atos-antigos", 1);
    expect(atosAntigos).toMatchObject({
      chamadas: 2,
      orgaos: 2,
      erros: 0,
      restantes: 0,
    });

    // 5. revalidacao (2 editais sem garantia com limite 1 -> 2 lotes)
    await database.query({
      text: `
        UPDATE conferencias
        SET conferido_em = now() - interval '20 years'
        WHERE edital_id IN (
          SELECT id FROM editais WHERE numero_controle_pncp = ANY($1)
        );
      `,
      values: [[PREFIXO + "orq-1", PREFIXO + "orq-2"]],
    });
    const revalidacao = await chamar("revalidacao", 1);
    expect(revalidacao).toMatchObject({
      chamadas: 2,
      candidatos: 2,
      erros: 0,
      restantes: 0,
    });

    // 6. detalhes (orq-3 e os 2 da incremental ainda elegíveis — orq-1 e orq-2 ganharam ato da compra e são pulados!)
    const detalhes = await chamar("detalhes", 2);
    expect(detalhes).toMatchObject({
      chamadas: 2,
      hidratados: 3,
      erros: 0,
      restantes: 0,
    });

    // 7. origem (2 editais PCP com limite 1 -> 2 lotes)
    const conferidoNaOrigem = await chamar("origem", 1);
    expect(conferidoNaOrigem).toMatchObject({
      chamadas: 2,
      conferidos: 2,
      estados: { aceitando: 2 },
      restantes: 0,
    });

    // 8. qualidade (1 chamada encerrando a rodada na coleta incremental)
    const qualidade = await chamar("qualidade", undefined, {
      coletaId: incremental.coleta_id,
    });
    expect(qualidade).toMatchObject({
      chamadas: 1,
      coleta_id: incremental.coleta_id,
      confirmados: 2,
      divergencias: 0,
      restantes: 0,
    });
  });

  test("rodadaDaHora do agendador executa a sequência completa da hora integrada ao endpoint (incluindo fallback 409 -> completa, Onda 2 detalhes e qualidade após origem)", async () => {
    const htmlPcp = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../fixtures/origem/pcp-recebendo-propostas.html",
      ),
      "utf8",
    );
    const linkPcp =
      "https://www.portaldecompraspublicas.com.br/processos/MG/rodada-1";

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      propostasAbertas: ({ pagina }) => {
        const paginas = [
          [
            itemPncp("rodada-1", {
              modalidadeId: 6,
              dataEncerramentoProposta: "2030-06-01T10:00:00",
              linkSistemaOrigem: linkPcp,
            }),
          ],
          [
            itemPncp("rodada-2", {
              modalidadeId: 6,
              dataEncerramentoProposta: "2030-06-02T10:00:00",
            }),
          ],
        ];

        return {
          data: paginas[pagina - 1] ?? [],
          totalPaginas: paginas.length,
          numeroPagina: pagina,
        };
      },
      atualizadas: ({ modalidade }) =>
        modalidade === 6
          ? {
              data: [
                itemPncp("rodada-3", {
                  dataEncerramentoProposta: "2030-06-03T10:00:00",
                }),
              ],
              totalRegistros: 1,
              totalPaginas: 1,
            }
          : { status: 204 },
      contratosAtualizados: () => ({ status: 204 }),
      atasAtualizadas: () => ({ status: 204 }),
      contratosDoOrgao: () => ({ status: 204 }),
      atasDaCompra: () => [],
      compra: () => null,
    });

    jest.spyOn(origem, "baixar").mockImplementation(async (url) => ({
      html: htmlPcp,
      urlFinal: url,
    }));

    const ponte = criarFetchDoCronEmProcesso();
    const disparar = (modo, opcoes = {}) =>
      dispararColeta({
        url: URL_EM_PROCESSO,
        segredo: SEGREDO,
        modo,
        paginasPorChamada: 1,
        ...opcoes,
        fetch: ponte.fetch,
        esperar: async () => {},
        avisar: () => {},
      });

    // 1ª rodada em hora de incremental sem coleta anterior: 409 -> cai para completa.
    const okPrimeira = await rodadaDaHora({
      agora: () => new Date("2026-11-19T21:03:00Z"),
      disparar,
      avisar: () => {},
    });

    expect(okPrimeira).toBe(true);
    expect(ponte.chamadas.map(({ modo, status }) => [modo, status])).toEqual([
      ["incremental", 409],
      ["completa", 200],
      ["completa", 200],
      ["atos", 200],
      ["atos-antigos", 200],
      ["revalidacao", 200],
      ["detalhes", 200],
      ["origem", 200],
      ["qualidade", 200],
    ]);

    const coletaPrimeiraId = ponte.chamadas[1].corpo.coleta_id;
    expect(
      new URL(ponte.chamadas.at(-1).url).searchParams.get("coletaId"),
    ).toBe(coletaPrimeiraId);

    // 2ª rodada na hora seguinte: agora existe coleta íntegra, então incremental roda com 200.
    const chamadasAntes = ponte.chamadas.length;
    const okSegunda = await rodadaDaHora({
      agora: () => new Date("2026-11-19T22:03:00Z"),
      disparar,
      avisar: () => {},
    });

    expect(okSegunda).toBe(true);
    expect(
      ponte.chamadas
        .slice(chamadasAntes)
        .map(({ modo, status }) => [modo, status]),
    ).toEqual([
      ["incremental", 200],
      ["atos", 200],
      ["atos-antigos", 200],
      ["revalidacao", 200],
      ["detalhes", 200],
      ["origem", 200],
      ["qualidade", 200],
    ]);

    const coletaSegundaId = ponte.chamadas[chamadasAntes].corpo.coleta_id;
    expect(
      new URL(ponte.chamadas.at(-1).url).searchParams.get("coletaId"),
    ).toBe(coletaSegundaId);

    const registradas = await coletasNovas();
    expect(registradas).toHaveLength(2);
    expect(registradas[0].qualidade).not.toBeNull();
    expect(registradas[1].qualidade).not.toBeNull();
    expect(await editaisDeTeste()).toHaveLength(3);
  });

  test("qualidade da rodada é gravada somente após Confirmação na origem e reflete a própria rodada no histórico, em /api/v1/status e em conferir-qualidade.js", async () => {
    const htmlAceitando = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../fixtures/origem/pcp-recebendo-propostas.html",
      ),
      "utf8",
    );
    const htmlFinalizado = fs.readFileSync(
      path.join(
        __dirname,
        "../../../../fixtures/origem/pcp-processo-finalizado.html",
      ),
      "utf8",
    );
    const links = [1, 2, 3, 4].map(
      (n) =>
        `https://www.portaldecompraspublicas.com.br/processos/MG/qual-rodada-${n}`,
    );

    const editaisDaHora = links.map((link, indice) =>
      itemPncp(`qual-rodada-${indice + 1}`, {
        sequencialCompra: 601 + indice,
        modalidadeId: 6,
        dataEncerramentoProposta: `2030-06-0${indice + 1}T10:00:00`,
        linkSistemaOrigem: link,
      }),
    );

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      propostasAbertas: {
        data: editaisDaHora,
        totalPaginas: 1,
        numeroPagina: 1,
      },
      atualizadas: ({ modalidade }) =>
        modalidade === 6
          ? { data: editaisDaHora, totalRegistros: 4, totalPaginas: 1 }
          : { status: 204 },
      contratosAtualizados: () => ({ status: 204 }),
      atasAtualizadas: () => ({ status: 204 }),
      contratosDoOrgao: () => ({ status: 204 }),
      atasDaCompra: () => [],
      compra: () => null,
    });

    // Hora 1: todos os 4 editais aceitando na origem.
    const linksEncerrados = new Set();
    jest.spyOn(origem, "baixar").mockImplementation(async (url) => ({
      html: linksEncerrados.has(url) ? htmlFinalizado : htmlAceitando,
      urlFinal: url,
    }));

    const ponte = criarFetchDoCronEmProcesso();
    const qualidadeAntesDoFechamento = [];

    const fetchObservado = async (url, opcoes) => {
      const modo = new URL(url).searchParams.get("modo");
      const coletaAlvo = new URL(url).searchParams.get("coletaId");

      // Logo antes de ?modo=qualidade rodar (já depois de origem), a linha ainda não tem qualidade.
      if (modo === "qualidade" && coletaAlvo) {
        const antes = await database.query({
          text: "SELECT qualidade FROM coletas WHERE id = $1;",
          values: [coletaAlvo],
        });
        qualidadeAntesDoFechamento.push({
          momento: "antes-de-qualidade",
          coletaId: coletaAlvo,
          qualidade: antes.rows[0]?.qualidade ?? null,
        });
      }

      const resposta = await ponte.fetch(url, opcoes);

      // Logo após completa/incremental concluir, qualidade ainda deve estar nula.
      if (modo === "completa" || modo === "incremental") {
        const corpo = await resposta.json();

        if (resposta.ok && corpo.proximo === null && corpo.coleta_id) {
          const aposColeta = await database.query({
            text: "SELECT qualidade FROM coletas WHERE id = $1;",
            values: [corpo.coleta_id],
          });
          qualidadeAntesDoFechamento.push({
            momento: `apos-${modo}`,
            coletaId: corpo.coleta_id,
            qualidade: aposColeta.rows[0]?.qualidade ?? null,
          });
        }
      }

      return resposta;
    };

    const disparar = (modo, opcoes = {}) =>
      dispararColeta({
        url: URL_EM_PROCESSO,
        segredo: SEGREDO,
        modo,
        limite: modo === "origem" ? 1 : undefined,
        ...opcoes,
        fetch: fetchObservado,
        esperar: async () => {},
        avisar: () => {},
      });

    const okHora1 = await rodadaDaHora({
      agora: () => new Date("2026-11-22T09:05:00Z"),
      disparar,
      avisar: () => {},
    });
    expect(okHora1).toBe(true);

    const [coleta1] = await coletasNovas();
    const pcpHora1 = coleta1.qualidade.cobertura.find(
      (linha) => linha.plataforma === "portal_de_compras_publicas",
    );

    // Qualidade ficou null após completa e antes do passo qualidade; após fechar a rodada,
    // já reflete as 4 confirmações obtidas na etapa origem desta própria hora.
    expect(qualidadeAntesDoFechamento).toEqual([
      { momento: "apos-completa", coletaId: coleta1.id, qualidade: null },
      { momento: "antes-de-qualidade", coletaId: coleta1.id, qualidade: null },
    ]);
    expect(coleta1.qualidade.origem).toMatchObject({
      confirmados: 4,
      divergencias: 0,
      taxaDeDivergencia: 0,
    });
    expect(pcpHora1).toMatchObject({
      plataforma: "portal_de_compras_publicas",
      abertos: 4,
      verificadosNaOrigem: 4,
      cobertura: 1,
    });

    // /api/v1/status e conferir-qualidade.js permanecem coerentes com o retrato gravado.
    const statusHora1 = await buscarStatusDe(`${urlDeTeste()}/api/v1/status`);
    expect(statusHora1.qualidade.indicadores.origem).toMatchObject({
      confirmados: 4,
      divergencias: 0,
      taxaDeDivergencia: 0,
    });
    const avisosHora1 = [];
    expect(
      await conferirAlertas({
        buscarStatus: () => buscarStatusDe(`${urlDeTeste()}/api/v1/status`),
        avisar: (texto) => avisosHora1.push(texto),
      }),
    ).toBe(true);
    expect(avisosHora1).toEqual(["Qualidade do feed: nenhum alerta."]);

    // Hora 2: envelhece conferido_em na origem (> 1h) para a etapa origem reavaliar
    // os 4 editais; 3 deles agora fecharam na plataforma (3/4 = 75% de Divergência PNCP × origem).
    await database.query({
      text: `
        UPDATE conferencias_na_origem
        SET conferido_em = now() - interval '2 hours'
        WHERE edital_id IN (
          SELECT id FROM editais WHERE numero_controle_pncp = ANY($1)
        );
      `,
      values: [editaisDaHora.map((item) => item.numeroControlePNCP)],
    });
    linksEncerrados.add(links[1]);
    linksEncerrados.add(links[2]);
    linksEncerrados.add(links[3]);

    const okHora2 = await rodadaDaHora({
      agora: () => new Date("2026-11-22T10:05:00Z"),
      disparar,
      avisar: () => {},
    });
    expect(okHora2).toBe(true);

    const coletasDaRodada = await coletasNovas();
    expect(coletasDaRodada).toHaveLength(2);
    const [coleta1Depois, coleta2] = coletasDaRodada;

    // Hora 1 permanece preservada (0 divergências); Hora 2 ficou null após incremental
    // e, após a origem da Hora 2, gravou as 3 divergências obtidas na PRÓPRIA rodada horária.
    expect(qualidadeAntesDoFechamento.slice(2)).toEqual([
      { momento: "apos-incremental", coletaId: coleta2.id, qualidade: null },
      { momento: "antes-de-qualidade", coletaId: coleta2.id, qualidade: null },
    ]);
    expect(coleta1Depois.qualidade.origem).toMatchObject({
      confirmados: 4,
      divergencias: 0,
      taxaDeDivergencia: 0,
    });
    expect(coleta2.qualidade.origem).toMatchObject({
      confirmados: 4,
      divergencias: 3,
      taxaDeDivergencia: 0.75,
    });
    expect(coleta2.qualidade.exclusoes.porMotivo.fechou_na_origem).toBe(3);
    expect(coleta2.qualidade.exclusoes.noFeed).toBe(1);

    expect(coleta2.qualidade.origem).toMatchObject({
      confirmados: 4,
      divergencias: 3,
      taxaDeDivergencia: 0.75,
    });
    expect(coleta1Depois.qualidade.origem).toMatchObject({
      confirmados: 4,
      divergencias: 0,
      taxaDeDivergencia: 0,
    });

    // /api/v1/status e conferir-qualidade.js concordam com o retrato da Hora 2 e
    // sinalizam o alerta crítico de divergências em alta.
    const statusHora2 = await buscarStatusDe(`${urlDeTeste()}/api/v1/status`);
    expect(statusHora2.qualidade.indicadores.origem).toMatchObject({
      confirmados: 4,
      divergencias: 3,
      taxaDeDivergencia: 0.75,
    });
    expect(
      statusHora2.qualidade.indicadores.exclusoes.porMotivo.fechou_na_origem,
    ).toBe(3);
    expect(
      statusHora2.qualidade.indicadores.cobertura.find(
        (linha) => linha.plataforma === "portal_de_compras_publicas",
      ),
    ).toMatchObject({
      abertos: 4,
      verificadosNaOrigem: 4,
      cobertura: 1,
    });
    expect(statusHora2.qualidade.alertas).toContainEqual(
      expect.objectContaining({
        codigo: "divergencias_em_alta",
        nivel: "critico",
      }),
    );

    const avisosHora2 = [];
    expect(
      await conferirAlertas({
        buscarStatus: () => buscarStatusDe(`${urlDeTeste()}/api/v1/status`),
        avisar: (texto) => avisosHora2.push(texto),
      }),
    ).toBe(false);
    expect(avisosHora2.join("\n")).toMatch(/\[critico\] divergencias_em_alta:/);
  });

  test("intercalação incremental em rodada longa de detalhes renova a Garantia de 3 horas sem interromper a drenagem", async () => {
    const MINUTO = 60 * 1000;
    const editais = [1, 2, 3, 4].map((seq) =>
      itemPncp(`interc-${seq}`, {
        sequencialCompra: 500 + seq,
        modalidadeId: 6,
        dataEncerramentoProposta: "2030-06-01T10:00:00",
      }),
    );

    injetarRelogioDoPncp();
    simularFetchDoPncp({
      propostasAbertas: { data: editais, totalPaginas: 1, numeroPagina: 1 },
      atualizadas: () => ({ status: 204 }),
      itens: ({ sequencial }) => [
        { numeroItem: 1, descricao: `Item ${sequencial}` },
      ],
    });

    const ponte = criarFetchDoCronEmProcesso();

    // Onda 1: completa íntegra grava os 4 editais e cria ponto de partida da incremental.
    const completa = await dispararColeta({
      url: URL_EM_PROCESSO,
      segredo: SEGREDO,
      modo: "completa",
      fetch: ponte.fetch,
      esperar: async () => {},
      avisar: () => {},
    });
    expect(completa).toMatchObject({ novos: 4, erros: 0 });

    // Envelhece a conferência (ainda dentro do dia da janela) para provar que a
    // intercalação incremental renova conferido_em para manter a Garantia de 3h.
    await database.query({
      text: `
        UPDATE conferencias
        SET conferido_em = GREATEST(
          date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo',
          now() - interval '15 seconds'
        )
        WHERE edital_id IN (
          SELECT id FROM editais WHERE numero_controle_pncp LIKE $1
        );
      `,
      values: [PREFIXO + "interc-%"],
    });
    const antes = await database.query({
      text: `
        SELECT e.numero_controle_pncp, c.conferido_em
        FROM editais e
        JOIN conferencias c ON c.edital_id = e.id
        WHERE e.numero_controle_pncp LIKE $1
        ORDER BY e.numero_controle_pncp;
      `,
      values: [PREFIXO + "interc-%"],
    });

    let relogioMs = 0;
    const chamadasDaDrenagem = [];
    const fetchComRelogio = async (url, opcoes) => {
      const resposta = await ponte.fetch(url, opcoes);
      const modo = new URL(url).searchParams.get("modo");
      chamadasDaDrenagem.push(modo);
      if (modo === "detalhes") relogioMs += 40 * MINUTO;
      return resposta;
    };

    const detalhes = await dispararColeta({
      url: URL_EM_PROCESSO,
      segredo: SEGREDO,
      modo: "detalhes",
      limite: 1,
      agora: () => relogioMs,
      intercalarCadaMs: 60 * MINUTO,
      fetch: fetchComRelogio,
      esperar: async () => {},
      avisar: () => {},
    });

    expect(detalhes).toMatchObject({
      chamadas: 4,
      hidratados: 4,
      intercalacoes: 1,
      restantes: 0,
    });
    // Lote 1 (+40m), Lote 2 (+80m >= 60m -> intercala incremental!), Lote 3 (+120m), Lote 4 (+160m, termina).
    expect(chamadasDaDrenagem).toEqual([
      "detalhes",
      "detalhes",
      "incremental",
      "detalhes",
      "detalhes",
    ]);

    const depois = await database.query({
      text: `
        SELECT e.numero_controle_pncp, e.detalhes_coletados_em, c.conferido_em
        FROM editais e
        JOIN conferencias c ON c.edital_id = e.id
        WHERE e.numero_controle_pncp LIKE $1
        ORDER BY e.numero_controle_pncp;
      `,
      values: [PREFIXO + "interc-%"],
    });

    for (let i = 0; i < 4; i++) {
      expect(depois.rows[i].detalhes_coletados_em).toBeInstanceOf(Date);
      expect(depois.rows[i].conferido_em.getTime()).toBeGreaterThan(
        antes.rows[i].conferido_em.getTime(),
      );
    }
  });
});

describe("atomicidade na hidratação de detalhes pelo cron", () => {
  const MARCA = "zzcronatomico";

  function futuro() {
    return new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
  }

  async function lerDetalhes(numero) {
    const editalRes = await database.query({
      text: `
        SELECT e.id, e.ramos, e.detalhes_coletados_em, e.arquivos_coletados_em, c.conferido_em
        FROM editais e
        LEFT JOIN conferencias c ON c.edital_id = e.id
        WHERE e.numero_controle_pncp = $1;
      `,
      values: [numero],
    });
    const linha = editalRes.rows[0] ?? null;

    if (!linha) return { edital: null, itens: [], arquivos: [] };

    const itens = await database.query({
      text: "SELECT * FROM itens WHERE edital_id = $1;",
      values: [linha.id],
    });
    const arquivos = await database.query({
      text: "SELECT * FROM arquivos WHERE edital_id = $1;",
      values: [linha.id],
    });

    return { edital: linha, itens: itens.rows, arquivos: arquivos.rows };
  }

  test("falha do PNCP em arquivos após itens responderem 200 na Onda 2 preserva o cabeçalho e mantém o edital pendente sem detalhes parciais", async () => {
    const numero = PREFIXO + "parcial-arquivos";
    const editalPncp = itemPncp("parcial-arquivos", {
      modalidadeId: 6,
      linkSistemaOrigem: LINK_COMPRAS_GOV,
      objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
      dataEncerramentoProposta: futuro(),
    });
    const itensPncp = [
      {
        numeroItem: 1,
        descricao: "BATATA inglesa orgânica",
        quantidade: 10,
        unidadeMedida: "Kg",
        materialOuServico: "M",
        temResultado: false,
        situacaoCompraItem: 1,
      },
    ];
    const arquivosPncp = [
      {
        sequencialDocumento: 1,
        titulo: '"edital-completo.pdf"',
        tipoDocumentoId: 2,
        tipoDocumentoNome: "Edital",
        url: `https://pncp.gov.br/pncp-api/v1/orgaos/${CNPJ}/compras/2026/1/arquivos/1`,
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      },
    ];

    // Onda 1: grava cabeçalho, conferência e ramo preliminar sem buscar itens/arquivos.
    const buscaOnda1 = simularPncp([[editalPncp]], {
      itens: () => itensPncp,
      arquivos: () => ({ status: 500 }),
    });

    const onda1 = await chamarCron(comSegredo());

    expect(onda1.status).toBe(200);
    expect(onda1.corpo).toMatchObject({
      modo: "completa",
      novos: 1,
      itens: 0,
      arquivos: 0,
      erros: 0,
    });
    expect(buscaOnda1.porRota.itens).toHaveLength(0);
    expect(buscaOnda1.porRota.arquivos).toHaveLength(0);

    // Onda 2 (1ª tentativa): itens 200, arquivos 500 -> rollback/sem gravação parcial.
    const primeiraOnda2 = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "10" },
    });

    expect(primeiraOnda2.status).toBe(200);
    expect(primeiraOnda2.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 0,
      itens: 0,
      arquivos: 0,
      erros: 1,
      proximo: null,
      restantes: 1,
    });

    const aposFalha = await lerDetalhes(numero);
    expect(aposFalha.edital).not.toBeNull();
    expect(aposFalha.edital.conferido_em).toBeInstanceOf(Date);
    expect(aposFalha.edital.ramos).toEqual(["ti"]);
    expect(aposFalha.edital.detalhes_coletados_em).toBeNull();
    expect(aposFalha.edital.arquivos_coletados_em).toBeNull();
    expect(aposFalha.itens).toEqual([]);
    expect(aposFalha.arquivos).toEqual([]);

    const buscaNotebook = await catalogo.buscar({
      palavra: `notebook ${MARCA}`,
    });
    const buscaBatata = await catalogo.buscar({ palavra: `batata ${MARCA}` });
    expect(buscaNotebook.editais.map((e) => e.numero_controle_pncp)).toEqual([
      numero,
    ]);
    expect(buscaBatata.editais).toEqual([]);

    // Onda 2 (2ª tentativa): PNCP volta a responder 200 nos dois endpoints -> hidratação completa.
    jest.restoreAllMocks();
    simularPncp([[editalPncp]], {
      itens: () => itensPncp,
      arquivos: () => arquivosPncp,
    });

    const segundaOnda2 = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "10" },
    });

    expect(segundaOnda2.status).toBe(200);
    expect(segundaOnda2.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 1,
      itens: 1,
      arquivos: 1,
      erros: 0,
      proximo: null,
      restantes: 0,
    });

    const hidratado = await lerDetalhes(numero);
    expect(hidratado.edital.ramos).toEqual(["ti", "alimentacao"]);
    expect(hidratado.edital.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(hidratado.edital.arquivos_coletados_em).toBeInstanceOf(Date);
    expect(hidratado.itens).toHaveLength(1);
    expect(hidratado.arquivos).toHaveLength(1);
    expect(hidratado.arquivos[0].titulo).toBe("edital-completo.pdf");

    const buscaBatataDepois = await catalogo.buscar({
      palavra: `batata ${MARCA}`,
    });
    expect(
      buscaBatataDepois.editais.map((e) => e.numero_controle_pncp),
    ).toEqual([numero]);
  });

  test("falha do PNCP em itens após arquivos responderem 200 na Onda 2 não grava arquivos parciais", async () => {
    const numero = PREFIXO + "parcial-itens";
    const editalPncp = itemPncp("parcial-itens", {
      modalidadeId: 6,
      linkSistemaOrigem: LINK_COMPRAS_GOV,
      objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
      dataEncerramentoProposta: futuro(),
    });

    simularPncp([[editalPncp]], {
      itens: () => ({ status: 500 }),
      arquivos: () => [
        {
          sequencialDocumento: 1,
          titulo: "edital.pdf",
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          url: `https://pncp.gov.br/pncp-api/v1/orgaos/${CNPJ}/compras/2026/1/arquivos/1`,
        },
      ],
    });

    const onda1 = await chamarCron(comSegredo());
    expect(onda1.status).toBe(200);

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "10" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 0,
      itens: 0,
      arquivos: 0,
      erros: 1,
      proximo: null,
      restantes: 1,
    });

    const aposFalha = await lerDetalhes(numero);
    expect(aposFalha.edital).not.toBeNull();
    expect(aposFalha.edital.ramos).toEqual(["ti"]);
    expect(aposFalha.edital.detalhes_coletados_em).toBeNull();
    expect(aposFalha.edital.arquivos_coletados_em).toBeNull();
    expect(aposFalha.itens).toEqual([]);
    expect(aposFalha.arquivos).toEqual([]);
  });
});

describe("duas ondas e fila priorizada de detalhes (?modo=detalhes)", () => {
  function daquiADias(dias) {
    return new Date(Date.now() + dias * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19);
  }

  async function inserirEmpresa({ cnpj, ramos, diasAtras = 0 }) {
    const resultado = await database.query({
      text: `
        INSERT INTO empresas (cnpj, razao_social, pode_licitar, ramos,
          dados_publicos_em, criado_em, atualizado_em)
        VALUES (
          $1, 'EMPRESA CRON LTDA', true, $2,
          now() - make_interval(days => $3),
          now() - make_interval(days => $3),
          now() - make_interval(days => $3)
        )
        RETURNING id;
      `,
      values: [cnpj, ramos, diasAtras],
    });

    return resultado.rows[0].id;
  }

  async function lerEstado(numero) {
    const { rows } = await database.query({
      text: `
        SELECT e.id, e.ramos, e.detalhes_coletados_em, e.arquivos_coletados_em,
          c.conferido_em,
          (SELECT count(*)::int FROM itens WHERE edital_id = e.id) AS total_itens,
          (SELECT count(*)::int FROM arquivos WHERE edital_id = e.id) AS total_arquivos
        FROM editais e
        LEFT JOIN conferencias c ON c.edital_id = e.id
        WHERE e.numero_controle_pncp = $1;
      `,
      values: [numero],
    });

    return rows[0] ?? null;
  }

  test("Onda 2 ignora editais já excluídos pelos dados do cabeçalho ou com ato da compra ativo", async () => {
    const condenados = [
      itemPncp("cond-revogada", {
        sequencialCompra: 101,
        modalidadeId: 6,
        situacaoCompraId: 2,
        situacaoCompraNome: "Revogada",
        dataEncerramentoProposta: daquiADias(10),
      }),
      itemPncp("cond-anulada", {
        sequencialCompra: 102,
        modalidadeId: 6,
        situacaoCompraId: 3,
        situacaoCompraNome: "Anulada",
        dataEncerramentoProposta: daquiADias(10),
      }),
      itemPncp("cond-suspensa", {
        sequencialCompra: 103,
        modalidadeId: 6,
        situacaoCompraId: 4,
        situacaoCompraNome: "Suspensa",
        dataEncerramentoProposta: daquiADias(10),
      }),
      itemPncp("cond-vencido", {
        sequencialCompra: 104,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataEncerramentoProposta: daquiADias(-1),
      }),
      itemPncp("cond-sem-prazo-disputa", {
        sequencialCompra: 105,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataEncerramentoProposta: null,
      }),
      itemPncp("cond-prazo-implausivel", {
        sequencialCompra: 106,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataAberturaProposta: daquiADias(-1),
        dataEncerramentoProposta: daquiADias(320),
      }),
      itemPncp("cond-com-contrato", {
        sequencialCompra: 107,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataEncerramentoProposta: daquiADias(10),
      }),
    ];

    const elegiveis = [
      itemPncp("eleg-pregao", {
        sequencialCompra: 201,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataEncerramentoProposta: daquiADias(10),
      }),
      itemPncp("eleg-ata-cancelada", {
        sequencialCompra: 202,
        modalidadeId: 6,
        situacaoCompraId: 1,
        dataEncerramentoProposta: daquiADias(12),
      }),
      itemPncp("eleg-credenciamento", {
        sequencialCompra: 203,
        modalidadeId: 12,
        situacaoCompraId: 1,
        dataEncerramentoProposta: null,
      }),
    ];

    const simulado = simularPncp([[...condenados, ...elegiveis]], {
      itens: ({ sequencial }) => [
        { numeroItem: 1, descricao: `Item do ${sequencial}` },
      ],
    });

    // Onda 1 grava todos os cabeçalhos sem chamar itens/arquivos.
    const onda1 = await chamarCron(comSegredo());
    expect(onda1.status).toBe(200);
    expect(onda1.corpo.novos).toBe(10);
    expect(simulado.porRota.itens).toHaveLength(0);

    // Atos da compra: contrato ativo no condenado, ata cancelada no elegível,
    // contrato ativo no credenciamento (fora de disputa -> continua elegível).
    await database.query({
      text: `
        INSERT INTO atos_da_compra
          (numero_controle_pncp, numero_controle_pncp_compra, tipo, cancelado, dados_pncp)
        VALUES
          ($1, $2, 'contrato', false, '{}'),
          ($3, $4, 'ata', true, '{}'),
          ($5, $6, 'contrato', false, '{}');
      `,
      values: [
        `${CNPJ}-2-000107/2026`,
        PREFIXO + "cond-com-contrato",
        `${PREFIXO}eleg-ata-cancelada-1`,
        PREFIXO + "eleg-ata-cancelada",
        `${CNPJ}-2-000203/2026`,
        PREFIXO + "eleg-credenciamento",
      ],
    });

    const onda2 = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "20" },
    });

    expect(onda2.status).toBe(200);
    expect(onda2.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 3,
      erros: 0,
      proximo: null,
      restantes: 0,
    });
    expect(simulado.porRota.itens.map((p) => p.sequencial).sort()).toEqual([
      201, 202, 203,
    ]);
    for (const condenado of condenados) {
      expect(
        (await lerEstado(condenado.numeroControlePNCP)).detalhes_coletados_em,
      ).toBeNull();
    }
  });

  test("Onda 2 ordena por ramos de empresas acompanhadas ou pesquisadas recentemente e depois por encerramento ASC NULLS LAST em múltiplos lotes", async () => {
    // Empresa acompanhada por usuário (mesmo antiga -> continua prioritária).
    const empresaAcompanhadaId = await inserirEmpresa({
      cnpj: EMPRESA_ACOMPANHADA_CNPJ,
      ramos: ["ti"],
      diasAtras: 90,
    });
    await database.query({
      text: "INSERT INTO usuarios (telefone, empresa_id) VALUES ($1, $2);",
      values: [USUARIO_TELEFONE, empresaAcompanhadaId],
    });
    // Empresa sem usuário, pesquisada há 2 dias (recente -> prioritária).
    await inserirEmpresa({
      cnpj: EMPRESA_RECENTE_CNPJ,
      ramos: ["saude"],
      diasAtras: 2,
    });
    // Empresa sem usuário, pesquisada há 30 dias (antiga -> NÃO prioritária).
    await inserirEmpresa({
      cnpj: EMPRESA_ANTIGA_CNPJ,
      ramos: ["obras"],
      diasAtras: 30,
    });

    const pagina = [
      itemPncp("ord-obras-curto", {
        sequencialCompra: 301,
        modalidadeId: 6,
        objetoCompra: "CONTRATAÇÃO DE OBRAS DE PAVIMENTAÇÃO ASFÁLTICA",
        dataEncerramentoProposta: daquiADias(2),
      }),
      itemPncp("ord-limpeza-medio", {
        sequencialCompra: 302,
        modalidadeId: 6,
        objetoCompra: "SERVIÇOS DE LIMPEZA PREDIAL E CONSERVAÇÃO",
        dataEncerramentoProposta: daquiADias(5),
      }),
      itemPncp("ord-cred-sem-prazo", {
        sequencialCompra: 303,
        modalidadeId: 12,
        objetoCompra: "CREDENCIAMENTO DE SERVIÇOS GERAIS",
        dataEncerramentoProposta: null,
      }),
      itemPncp("ord-ti-longo", {
        sequencialCompra: 304,
        modalidadeId: 6,
        objetoCompra: "AQUISIÇÃO DE NOTEBOOKS E SERVIDORES",
        dataEncerramentoProposta: daquiADias(20),
      }),
      itemPncp("ord-saude-medio", {
        sequencialCompra: 305,
        modalidadeId: 6,
        objetoCompra: "AQUISIÇÃO DE MEDICAMENTOS HOSPITALARES",
        dataEncerramentoProposta: daquiADias(10),
      }),
    ];

    const simulado = simularPncp([pagina], {
      itens: ({ sequencial }) => [
        { numeroItem: 1, descricao: `Item ${sequencial}` },
      ],
      arquivos: ({ sequencial }) => [
        {
          sequencialDocumento: 1,
          titulo: `edital-${sequencial}.pdf`,
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          url: `https://pncp.gov.br/arq/${sequencial}`,
        },
      ],
    });

    await chamarCron(comSegredo());

    const lote1 = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "2" },
    });
    expect(lote1.status).toBe(200);
    expect(lote1.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 2,
      prioritarios: 2,
      arquivos: 2,
      arquivos_adiados: 0,
      proximo: expect.any(String),
      restantes: 3,
    });

    const lote2 = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "detalhes",
        limite: "2",
        proximo: lote1.corpo.proximo,
      },
    });
    expect(lote2.status).toBe(200);
    expect(lote2.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 2,
      prioritarios: 0,
      arquivos: 0,
      arquivos_adiados: 2,
      proximo: expect.any(String),
      restantes: 1,
    });

    const lote3 = await chamarCron({
      ...comSegredo(),
      consulta: {
        modo: "detalhes",
        limite: "2",
        proximo: lote2.corpo.proximo,
      },
    });
    expect(lote3.status).toBe(200);
    expect(lote3.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 1,
      prioritarios: 0,
      arquivos: 0,
      arquivos_adiados: 1,
      proximo: null,
      restantes: 0,
    });

    // Ordem exata: saúde (prioritário, 10d) -> ti (prioritário, 20d) ->
    // obras (não prioritário, 2d) -> limpeza (5d) -> credenciamento (sem prazo).
    expect(simulado.porRota.itens.map((p) => p.sequencial)).toEqual([
      305, 304, 301, 302, 303,
    ]);
    // Só os 2 prioritários tiveram busca imediata de arquivos (nenhum era Compras.gov.br).
    expect(simulado.porRota.arquivos.map((p) => p.sequencial)).toEqual([
      305, 304,
    ]);
  });

  test("Onda 2 adia arquivos fora do Compras.gov.br e da fila prioritária, mas busca imediatamente em pregões no Compras.gov.br e na fila prioritária", async () => {
    const empresaId = await inserirEmpresa({
      cnpj: EMPRESA_ACOMPANHADA_CNPJ,
      ramos: ["ti"],
    });
    await database.query({
      text: "INSERT INTO usuarios (telefone, empresa_id) VALUES ($1, $2);",
      values: [USUARIO_TELEFONE, empresaId],
    });

    const pagina = [
      itemPncp("arq-compras-gov", {
        sequencialCompra: 401,
        modalidadeId: 6,
        objetoCompra: "SERVIÇOS DE LIMPEZA PREDIAL",
        linkSistemaOrigem: LINK_COMPRAS_GOV,
        dataEncerramentoProposta: daquiADias(10),
      }),
      itemPncp("arq-prioritario-bll", {
        sequencialCompra: 402,
        modalidadeId: 8,
        objetoCompra: "AQUISIÇÃO DE NOTEBOOKS CORPORATIVOS",
        linkSistemaOrigem:
          "https://bllcompras.com/Process/ProcessView?param1=1",
        dataEncerramentoProposta: daquiADias(15),
      }),
      itemPncp("arq-comum-bll", {
        sequencialCompra: 403,
        modalidadeId: 8,
        objetoCompra: "SERVIÇOS DE LIMPEZA PREDIAL",
        linkSistemaOrigem:
          "https://bllcompras.com/Process/ProcessView?param1=2",
        dataEncerramentoProposta: daquiADias(12),
      }),
      itemPncp("arq-dispensa-compras-gov", {
        sequencialCompra: 404,
        modalidadeId: 8,
        objetoCompra: "SERVIÇOS DE LIMPEZA PREDIAL",
        linkSistemaOrigem: LINK_COMPRAS_GOV,
        dataEncerramentoProposta: daquiADias(14),
      }),
    ];

    const simulado = simularPncp([pagina], {
      itens: ({ sequencial }) => [
        { numeroItem: 1, descricao: `Item ${sequencial}` },
      ],
      arquivos: ({ sequencial }) => [
        {
          sequencialDocumento: 1,
          titulo: `edital-${sequencial}.pdf`,
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          url: `https://pncp.gov.br/arq/${sequencial}`,
        },
      ],
    });

    await chamarCron(comSegredo());

    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: "10" },
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      modo: "detalhes",
      hidratados: 4,
      prioritarios: 1,
      itens: 4,
      arquivos: 2,
      arquivos_adiados: 2,
      erros: 0,
      proximo: null,
      restantes: 0,
    });

    // Todos tiveram itens buscados; só 402 (prioritário) e 401 (Pregão Compras.gov.br)
    // tiveram arquivos buscados imediatamente.
    expect(simulado.porRota.itens.map((p) => p.sequencial)).toEqual([
      402, 401, 403, 404,
    ]);
    expect(simulado.porRota.arquivos.map((p) => p.sequencial)).toEqual([
      402, 401,
    ]);

    const estadoComprasGov = await lerEstado(PREFIXO + "arq-compras-gov");
    const estadoPrioritario = await lerEstado(PREFIXO + "arq-prioritario-bll");
    const estadoComumBll = await lerEstado(PREFIXO + "arq-comum-bll");
    const estadoDispensaCompras = await lerEstado(
      PREFIXO + "arq-dispensa-compras-gov",
    );

    expect(estadoComprasGov.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(estadoComprasGov.arquivos_coletados_em).toBeInstanceOf(Date);
    expect(estadoComprasGov.total_arquivos).toBe(1);

    expect(estadoPrioritario.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(estadoPrioritario.arquivos_coletados_em).toBeInstanceOf(Date);
    expect(estadoPrioritario.total_arquivos).toBe(1);

    expect(estadoComumBll.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(estadoComumBll.arquivos_coletados_em).toBeNull();
    expect(estadoComumBll.total_itens).toBe(1);
    expect(estadoComumBll.total_arquivos).toBe(0);

    expect(estadoDispensaCompras.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(estadoDispensaCompras.arquivos_coletados_em).toBeNull();
    expect(estadoDispensaCompras.total_arquivos).toBe(0);
  });
});

describe("edital que falha na Onda 2 e ritmo da drenagem (?modo=detalhes)", () => {
  function daquiADias(dias) {
    return new Date(Date.now() + dias * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19);
  }

  function elegivel(nome, sequencialCompra, dias, campos = {}) {
    return itemPncp(nome, {
      sequencialCompra,
      modalidadeId: 6,
      situacaoCompraId: 1,
      dataEncerramentoProposta: daquiADias(dias),
      ...campos,
    });
  }

  async function detalhes(limite) {
    const resposta = await chamarCron({
      ...comSegredo(),
      consulta: { modo: "detalhes", limite: String(limite) },
    });

    expect(resposta.status).toBe(200);

    return resposta.corpo;
  }

  test("o edital que o PNCP recusa vai para o fim da fila e não trava os outros", async () => {
    // O A encerra antes: sem falha, seria sempre o primeiro da fila.
    const sempreFalha = elegivel("falha-sempre", 301, 2);
    const segundo = elegivel("falha-segundo", 302, 5);
    const terceiro = elegivel("falha-terceiro", 303, 8);

    const simulado = simularPncp([[sempreFalha, segundo, terceiro]], {
      itens: ({ sequencial }) =>
        sequencial === 301
          ? { status: 404 }
          : [{ numeroItem: 1, descricao: `Item do ${sequencial}` }],
    });

    expect((await chamarCron(comSegredo())).corpo.novos).toBe(3);

    // 1º lote: só o A, que falha. O lote não hidratou nada e para.
    expect(await detalhes(1)).toMatchObject({
      candidatos: 1,
      hidratados: 0,
      erros: 1,
      restantes: 3,
      proximo: null,
    });

    // 2º lote: o A foi para o fim da fila; agora vem o próximo.
    expect(await detalhes(1)).toMatchObject({
      candidatos: 1,
      hidratados: 1,
      erros: 0,
      restantes: 2,
    });

    // 3º lote: o terceiro antes, o A por último (e falha de novo). Ainda
    // hidratou alguém, então pede outro lote.
    const terceiroLote = await detalhes(10);
    expect(terceiroLote).toMatchObject({
      candidatos: 2,
      hidratados: 1,
      erros: 1,
      restantes: 1,
    });
    expect(terceiroLote.proximo).not.toBeNull();

    // 4º lote: só sobrou o que falha. Nada hidratado: a Onda 2 para aqui,
    // no fim da fila, e não no meio dela.
    expect(await detalhes(10)).toMatchObject({
      candidatos: 1,
      hidratados: 0,
      erros: 1,
      restantes: 1,
      proximo: null,
    });

    const pedidos = simulado.porRota.itens.map((p) => p.sequencial);
    expect(pedidos.slice(0, 2)).toEqual([301, 302]);
    // No 3º lote saem juntos: o 303 começa antes do 301.
    expect(pedidos.slice(2, 4)).toEqual([303, 301]);
    expect(pedidos.slice(4)).toEqual([301]);
  });

  test("o edital que falhou volta ao seu lugar na fila quando muda no PNCP", async () => {
    const mudou = elegivel("volta-mudou", 311, 2);
    const outro = elegivel("volta-outro", 312, 5);
    const pagina = [mudou, outro];
    let falhar = true;

    const simulado = simularPncp([pagina], {
      itens: ({ sequencial }) =>
        sequencial === 311 && falhar
          ? { status: 500 }
          : [{ numeroItem: 1, descricao: `Item do ${sequencial}` }],
    });

    await chamarCron(comSegredo());
    expect(await detalhes(1)).toMatchObject({ hidratados: 0, erros: 1 });

    // O PNCP publica uma versão nova do edital e para de falhar.
    falhar = false;
    pagina[0] = { ...mudou, dataAtualizacaoGlobal: "2026-10-30T10:00:00" };
    expect((await chamarCron(comSegredo())).corpo.atualizados).toBe(1);

    // Volta a ser o primeiro: encerra antes e não tem mais falha marcada.
    expect(await detalhes(1)).toMatchObject({ hidratados: 1, erros: 0 });
    // O 500 é repetido pelo cliente: só o 311 foi pedido, nunca o 312.
    expect(new Set(simulado.porRota.itens.map((p) => p.sequencial))).toEqual(
      new Set([311]),
    );
  });

  test("hidrata vários editais do lote ao mesmo tempo", async () => {
    const editais = Array.from({ length: 10 }, (_, indice) =>
      elegivel(`paralelo-${indice}`, 400 + indice, 3 + indice),
    );
    let emAndamento = 0;
    let maximoEmAndamento = 0;

    simularPncp([editais], {
      itens: async ({ sequencial }) => {
        emAndamento++;
        maximoEmAndamento = Math.max(maximoEmAndamento, emAndamento);
        for (let volta = 0; volta < 10; volta++) {
          await new Promise((resolver) => setImmediate(resolver));
        }
        emAndamento--;

        return [{ numeroItem: 1, descricao: `Item do ${sequencial}` }];
      },
    });

    await chamarCron(comSegredo());

    expect(await detalhes(10)).toMatchObject({
      candidatos: 10,
      hidratados: 10,
      erros: 0,
      restantes: 0,
    });
    expect(maximoEmAndamento).toBeGreaterThan(1);
  });
});
