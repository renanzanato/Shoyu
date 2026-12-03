const database = require("../../../../infra/database.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");
const { simularFetchDoPncp } = require("../../pncp-simulado.js");

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
const itensDoPregao = require("../../../fixtures/pncp/itens-13937149000143-2024-2078.json");
const itensSigilosos = require("../../../fixtures/pncp/itens-46374500000194-2026-9448.json");
const arquivosDaDispensa = require("../../../fixtures/pncp/arquivos-46634044000174-2024-166.json");

const PREFIXO = "teste-coleta-executar-";
const LINK_COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=7";

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2026,
    sequencialCompra: 7,
    modalidadeId: 6,
    objetoCompra: `Objeto do edital ${nome}`,
    dataEncerramentoProposta: "2030-06-01T10:00:00",
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    linkSistemaOrigem: LINK_COMPRAS_GOV,
    orgaoEntidade: { cnpj: "11111111000111" },
    ...campos,
  };
}

// Simula o PNCP na fronteira do fetch: `editais` é a página única da listagem;
// `itens` e `arquivos` respondem as consultas de detalhes (função ou lista fixa).
function simularPncp({ editais, itens = [], arquivos = [] }) {
  // Cada simulação começa do zero, sem as chamadas da anterior.
  jest.restoreAllMocks();

  return simularFetchDoPncp({
    propostasAbertas: { data: editais, totalPaginas: 1 },
    itens,
    arquivos,
  });
}

// Executa a Onda 1 (presença) sem esperar de verdade, anotando as esperas pedidas.
async function executar(opcoes = {}) {
  const esperas = [];

  const resultado = await coleta.executar({
    pausaMs: 250,
    esperaInicialMs: 1000,
    esperar: async (ms) => esperas.push(ms),
    ...opcoes,
  });

  idsDasColetasDeTeste.push(resultado.coleta_id);

  return { resultado, esperas };
}

// Executa a Onda 2 (hidratação de detalhes) sem esperar de verdade.
async function hidratar(opcoes = {}) {
  const esperas = [];

  const resultado = await coleta.hidratarDetalhesPendentes({
    pausaMs: 250,
    esperaInicialMs: 1000,
    esperar: async (ms) => esperas.push(ms),
    ...opcoes,
  });

  return { resultado, esperas };
}

async function linhas(tabela, nome) {
  const resultado = await database.query({
    text: `
      SELECT ${tabela}.*
      FROM ${tabela}
      JOIN editais ON editais.id = ${tabela}.edital_id
      WHERE editais.numero_controle_pncp = $1
      ORDER BY ${tabela}.criado_em, ${tabela}.id;
    `,
    values: [PREFIXO + nome],
  });

  return resultado.rows;
}

async function editalSalvo(nome) {
  const resultado = await database.query({
    text: "SELECT * FROM editais WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + nome],
  });

  return resultado.rows[0];
}

let idsDasColetasDeTeste = [];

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

beforeEach(limpar);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

test("Onda 1 grava cabeçalhos e ramos preliminares sem buscar itens nem arquivos; Onda 2 hidrata itens e arquivos", async () => {
  const simulado = simularPncp({
    editais: [itemPncp("novo")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });

  const { resultado: onda1 } = await executar();

  expect(simulado.porRota.itens).toEqual([]);
  expect(simulado.porRota.arquivos).toEqual([]);
  expect(onda1).toMatchObject({
    novos: 1,
    itens: 0,
    arquivos: 0,
    erros: 0,
  });
  expect((await editalSalvo("novo")).detalhes_coletados_em).toBeNull();

  const { resultado: onda2 } = await hidratar();

  // cnpj, ano e sequencial saem do próprio edital.
  const contratacao = { cnpj: "11111111000111", ano: 2026, sequencial: 7 };

  expect(simulado.porRota.itens).toEqual([
    expect.objectContaining(contratacao),
  ]);
  expect(simulado.porRota.arquivos).toEqual([
    expect.objectContaining(contratacao),
  ]);

  expect(onda2).toMatchObject({
    modo: "detalhes",
    hidratados: 1,
    itens: 14,
    arquivos: 4,
    erros: 0,
  });

  const itens = await linhas("itens", "novo");

  expect(itens).toHaveLength(14);
  const batata = itens.find((item) => item.numero_item === 212776);
  // Do JSON do PNCP, só os campos que o catálogo lê: o resto já está nas
  // colunas, e o JSON inteiro dos itens enchia o banco.
  expect(batata.dados_pncp).toEqual({
    temResultado: true,
    situacaoCompraItem: 2,
  });
  expect(batata).toMatchObject({
    descricao: "BATATA, do reino, inglesa, de primeira",
    // O pg devolve numeric como texto para não perder precisão.
    quantidade: "60",
    valor_unitario_estimado: "8.23",
    valor_total: "493.8",
    unidade_medida: "Kg",
    material_ou_servico: "M",
    orcamento_sigiloso: false,
    tipo_beneficio: 1,
    tipo_beneficio_nome: "Participação exclusiva para ME/EPP",
  });

  const arquivos = await linhas("arquivos", "novo");

  expect(arquivos).toHaveLength(4);
  expect(
    arquivos.find((arquivo) => arquivo.sequencial_documento === 2),
  ).toMatchObject({
    titulo: "12.tr.pdf",
    tipo_documento_id: 4,
    tipo_documento_nome: "Termo de Referência",
    url: arquivosDaDispensa[1].url,
    // 15:49:11 em Brasília.
    data_publicacao_pncp: new Date("2024-08-19T18:49:11Z"),
    dados_pncp: arquivosDaDispensa[1],
  });
});

test("valor zero do item vira null no banco", async () => {
  simularPncp({ editais: [itemPncp("sigiloso")], itens: itensSigilosos });

  await executar();
  await hidratar();

  const [item] = await linhas("itens", "sigiloso");

  expect(item).toMatchObject({
    valor_unitario_estimado: null,
    valor_total: null,
    orcamento_sigiloso: true,
    catalogo_codigo_item: "619223",
    ncm_nbs_codigo: "90183999",
  });
});

test("edital inalterado já hidratado: não busca itens nem arquivos de novo", async () => {
  simularPncp({ editais: [itemPncp("a")], itens: itensDoPregao });
  await executar();
  await hidratar();

  const simulado = simularPncp({
    editais: [itemPncp("a")],
    itens: itensDoPregao,
  });
  const { resultado: onda1 } = await executar();
  const { resultado: onda2 } = await hidratar();

  expect(onda1).toMatchObject({ inalterados: 1, itens: 0, arquivos: 0 });
  expect(onda2).toMatchObject({ hidratados: 0, itens: 0, arquivos: 0 });
  expect(simulado.porRota.itens).toHaveLength(0);
  expect(simulado.porRota.arquivos).toHaveLength(0);
  expect(await linhas("itens", "a")).toHaveLength(14);
});

test("edital atualizado: Onda 1 reabre pendência e Onda 2 deixa só o que o PNCP mandou agora", async () => {
  simularPncp({
    editais: [itemPncp("a")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });
  await executar();
  await hidratar();

  const antes = (await linhas("itens", "a")).find(
    (item) => item.numero_item === itensDoPregao[0].numeroItem,
  );

  // O PNCP mudou a descrição do primeiro item e tirou os outros.
  const itemAlterado = { ...itensDoPregao[0], descricao: "BATATA, doce" };

  simularPncp({
    editais: [itemPncp("a", { dataAtualizacaoGlobal: "2026-10-01T09:00:00" })],
    itens: [itemAlterado],
    arquivos: arquivosDaDispensa.slice(0, 1),
  });

  const { resultado: onda1 } = await executar();
  const { resultado: onda2 } = await hidratar();

  expect(onda1).toMatchObject({ atualizados: 1, itens: 0, arquivos: 0 });
  expect(onda2).toMatchObject({ hidratados: 1, itens: 1, arquivos: 1 });

  const itens = await linhas("itens", "a");

  expect(itens).toHaveLength(1);
  expect(itens[0]).toMatchObject({
    // O item que continua é a mesma linha, atualizada.
    id: antes.id,
    criado_em: antes.criado_em,
    descricao: "BATATA, doce",
  });
  expect(itens[0].dados_pncp).toEqual({
    temResultado: itemAlterado.temResultado,
    situacaoCompraItem: itemAlterado.situacaoCompraItem,
  });
  expect(itens[0].atualizado_em > antes.atualizado_em).toBe(true);
  expect(await linhas("arquivos", "a")).toHaveLength(1);
});

test("faz pausa entre as consultas de detalhes na Onda 2 e acelera após respostas rápidas", async () => {
  simularPncp({ editais: [itemPncp("a"), itemPncp("b"), itemPncp("c")] });
  await executar();

  let instante = 10_000;
  const esperas = [];

  await hidratar({
    pausaMs: 250,
    agora: () => instante,
    esperar: async (ms) => {
      esperas.push(ms);
      instante += ms;
    },
  });

  // 6 chamadas na base de contratações (3 editais x itens/arquivos): a 1ª não
  // espera; a partir do 3º edital o ritmo adaptativo já acelerou (250 -> 187).
  expect(esperas).toEqual([250, 250, 250, 187, 187]);
});

test("repete a consulta de itens que falhou na Onda 2, com espera crescente", async () => {
  let falhasRestantes = 3;

  const simulado = simularPncp({
    editais: [itemPncp("a")],
    itens: () => {
      if (falhasRestantes-- > 0) return { status: 500 };

      return itensDoPregao;
    },
  });

  await executar();
  const { resultado, esperas } = await hidratar();

  expect(simulado.porRota.itens).toHaveLength(4);
  expect(esperas).toEqual(expect.arrayContaining([1000, 2000, 4000]));
  expect(resultado).toMatchObject({ itens: 14, erros: 0 });
});

test("itens que não vêm nem repetindo na Onda 2: conta erro e tenta de novo na próxima rodada", async () => {
  simularPncp({
    editais: [itemPncp("com-erro"), itemPncp("ok")],
    itens: () => ({ status: 500 }),
  });

  const onda1 = await executar();
  expect(onda1.resultado).toMatchObject({ novos: 2, itens: 0, erros: 0 });

  const primeira = await hidratar();

  // Os editais ficam salvos mesmo sem os itens.
  expect(primeira.resultado).toMatchObject({
    hidratados: 0,
    itens: 0,
    erros: 2,
    proximo: null,
    restantes: 2,
  });
  expect(await editalSalvo("com-erro")).toMatchObject({
    detalhes_coletados_em: null,
  });
  expect(primeira.resultado.detalhes_dos_erros).toHaveLength(2);
  expect(primeira.resultado.detalhes_dos_erros).toEqual(
    expect.arrayContaining([
      {
        numeroControlePNCP: PREFIXO + "com-erro",
        erro: expect.stringContaining(
          "Itens e arquivos: PNCP respondeu com status 500",
        ),
      },
      {
        numeroControlePNCP: PREFIXO + "ok",
        erro: expect.stringContaining(
          "Itens e arquivos: PNCP respondeu com status 500",
        ),
      },
    ]),
  );

  // Na rodada seguinte os itens voltam a responder: a Onda 2 hidrata os dois.
  const simulado = simularPncp({
    editais: [itemPncp("com-erro"), itemPncp("ok")],
    itens: itensSigilosos,
  });

  const segunda = await hidratar();

  expect(simulado.porRota.itens).toHaveLength(2);
  expect(segunda.resultado).toMatchObject({
    hidratados: 2,
    itens: 2,
    erros: 0,
    proximo: null,
    restantes: 0,
  });
  expect(await linhas("itens", "com-erro")).toHaveLength(1);
  expect((await editalSalvo("com-erro")).detalhes_coletados_em).toBeInstanceOf(
    Date,
  );
});

test("o registro da coleta completa guarda os cabeçalhos da Onda 1 e as medições das chamadas", async () => {
  let estourouUmaVez = false;

  simularPncp({
    editais: [itemPncp("a"), itemPncp("b")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });
  simularFetchDoPncp({
    propostasAbertas: () => {
      if (!estourouUmaVez) {
        estourouUmaVez = true;
        throw Object.assign(new Error("tempo esgotado"), {
          name: "TimeoutError",
        });
      }

      return { data: [itemPncp("a"), itemPncp("b")], totalPaginas: 1 };
    },
  });

  const { resultado } = await executar();

  // 2 tentativas na listagem (timeout + 200), sem itens nem arquivos.
  expect(resultado).toMatchObject({
    modo: "completa",
    novos: 2,
    itens: 0,
    arquivos: 0,
    chamadas: 2,
    recusas_429: 0,
    tempos_esgotados: 1,
    proximo: null,
    restantes: 0,
  });

  const registro = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [resultado.coleta_id],
  });

  expect(registro.rows[0]).toMatchObject({
    modo: "completa",
    novos: 2,
    itens: 0,
    arquivos: 0,
    chamadas: 2,
    tempos_esgotados: 1,
  });
  expect((await coleta.ultima()) ?? {}).toHaveProperty("itens");
});

test("item repetido na resposta do PNCP não derruba o salvamento", async () => {
  simularPncp({
    editais: [itemPncp("a")],
    itens: [itensDoPregao[0], { ...itensDoPregao[0], descricao: "repetido" }],
  });

  await executar();
  const { resultado } = await hidratar();

  expect(resultado).toMatchObject({ itens: 1, erros: 0 });
  expect((await linhas("itens", "a"))[0].descricao).toBe("repetido");
});

test("salvar o edital de novo sem mudança não apaga a marca de detalhes coletados", async () => {
  simularPncp({ editais: [itemPncp("a")] });
  await executar();
  await hidratar();

  expect(await edital.salvar(itemPncp("a"))).toBe("inalterado");
  expect((await editalSalvo("a")).detalhes_coletados_em).toBeInstanceOf(Date);
});

describe("ramos", () => {
  test("classifica preliminarmente pelo objeto na Onda 1 e refina com os itens na Onda 2", async () => {
    simularPncp({
      editais: [
        itemPncp("pelos-itens", { objetoCompra: "Aquisição de bens comuns" }),
        itemPncp("pelo-objeto", { objetoCompra: "AQUISIÇÃO DE NOTEBOOKS" }),
      ],
      itens: () => itensDoPregao,
    });

    await executar();

    // Na Onda 1, só o objeto entrou na classificação preliminar.
    expect((await editalSalvo("pelos-itens")).ramos).toEqual([
      "nao_classificado",
    ]);
    expect((await editalSalvo("pelo-objeto")).ramos).toEqual(["ti"]);

    await hidratar();

    // Na Onda 2, os dois recebem os itens de comida; o segundo também é de TI.
    expect((await editalSalvo("pelos-itens")).ramos).toEqual(["alimentacao"]);
    expect((await editalSalvo("pelo-objeto")).ramos).toEqual([
      "ti",
      "alimentacao",
    ]);
  });

  test("edital sem ramo identificado fica como não classificado", async () => {
    simularPncp({
      editais: [itemPncp("vago", { objetoCompra: "Aquisição de bens comuns" })],
    });

    await executar();
    await hidratar();

    expect((await editalSalvo("vago")).ramos).toEqual(["nao_classificado"]);
  });

  test("se os itens falharem na Onda 2, mantém ramo preliminar do objeto e corrige na próxima tentativa", async () => {
    const editais = [itemPncp("a", { objetoCompra: "AQUISIÇÃO DE NOTEBOOKS" })];

    simularPncp({
      editais,
      itens: () => ({ status: 500 }),
    });
    await executar();
    await hidratar();

    expect((await editalSalvo("a")).ramos).toEqual(["ti"]);

    simularPncp({ editais, itens: itensDoPregao });
    await hidratar();

    expect((await editalSalvo("a")).ramos).toEqual(["ti", "alimentacao"]);
  });
});
