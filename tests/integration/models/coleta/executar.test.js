const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const pncp = require("../../../../infra/pncp.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
const itensDoPregao = require("../../../fixtures/pncp/itens-13937149000143-2024-2078.json");
const itensSigilosos = require("../../../fixtures/pncp/itens-46374500000194-2026-9448.json");
const arquivosDaDispensa = require("../../../fixtures/pncp/arquivos-46634044000174-2024-166.json");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-coleta-executar-";

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2026,
    sequencialCompra: 7,
    objetoCompra: `Objeto do edital ${nome}`,
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    orgaoEntidade: { cnpj: "11111111000111" },
    ...campos,
  };
}

// Simula o PNCP: `editais` é a página única da listagem; `itens` e `arquivos`
// respondem as consultas de detalhes (função ou lista fixa).
function simularPncp({ editais, itens = [], arquivos = [] }) {
  // Cada simulação começa do zero, sem as chamadas da anterior.
  jest.restoreAllMocks();

  const responder = (resposta) => async (contratacao) =>
    typeof resposta === "function" ? resposta(contratacao) : resposta;

  return {
    listagem: jest
      .spyOn(pncp, "buscarPropostasAbertas")
      .mockResolvedValue({ data: editais, totalPaginas: 1 }),
    itens: jest.spyOn(pncp, "buscarItens").mockImplementation(responder(itens)),
    arquivos: jest
      .spyOn(pncp, "buscarArquivos")
      .mockImplementation(responder(arquivos)),
  };
}

// Executa a coleta sem esperar de verdade, anotando as esperas pedidas.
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

test("edital novo: busca e salva os itens e os arquivos dele", async () => {
  const simulado = simularPncp({
    editais: [itemPncp("novo")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });

  const { resultado } = await executar();

  // cnpj, ano e sequencial saem do próprio edital.
  const contratacao = { cnpj: "11111111000111", ano: 2026, sequencial: 7 };

  expect(simulado.itens).toHaveBeenCalledWith(contratacao);
  expect(simulado.arquivos).toHaveBeenCalledWith(contratacao);

  expect(resultado).toMatchObject({
    novos: 1,
    itens: 14,
    arquivos: 4,
    erros: 0,
  });

  const itens = await linhas("itens", "novo");

  expect(itens).toHaveLength(14);
  expect(itens.find((item) => item.numero_item === 212776)).toMatchObject({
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
    dados_pncp: itensDoPregao[0],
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

  const [item] = await linhas("itens", "sigiloso");

  expect(item).toMatchObject({
    valor_unitario_estimado: null,
    valor_total: null,
    orcamento_sigiloso: true,
    catalogo_codigo_item: "619223",
    ncm_nbs_codigo: "90183999",
  });
});

test("edital inalterado: não busca itens nem arquivos de novo", async () => {
  simularPncp({ editais: [itemPncp("a")], itens: itensDoPregao });
  await executar();

  const simulado = simularPncp({
    editais: [itemPncp("a")],
    itens: itensDoPregao,
  });
  const { resultado } = await executar();

  expect(resultado).toMatchObject({ inalterados: 1, itens: 0, arquivos: 0 });
  expect(simulado.itens).not.toHaveBeenCalled();
  expect(simulado.arquivos).not.toHaveBeenCalled();
  expect(await linhas("itens", "a")).toHaveLength(14);
});

test("edital atualizado: busca de novo e deixa só o que o PNCP mandou agora", async () => {
  simularPncp({
    editais: [itemPncp("a")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });
  await executar();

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

  const { resultado } = await executar();

  expect(resultado).toMatchObject({ atualizados: 1, itens: 1, arquivos: 1 });

  const itens = await linhas("itens", "a");

  expect(itens).toHaveLength(1);
  expect(itens[0]).toMatchObject({
    // O item que continua é a mesma linha, atualizada.
    id: antes.id,
    criado_em: antes.criado_em,
    descricao: "BATATA, doce",
    dados_pncp: itemAlterado,
  });
  expect(itens[0].atualizado_em > antes.atualizado_em).toBe(true);
  expect(await linhas("arquivos", "a")).toHaveLength(1);
});

test("faz a pausa da coleta antes de cada consulta de itens e de arquivos", async () => {
  simularPncp({ editais: [itemPncp("a"), itemPncp("b")] });

  const { esperas } = await executar({ pausaMs: 250 });

  // 2 editais x (itens + arquivos).
  expect(esperas).toEqual([250, 250, 250, 250]);
});

test("repete a consulta de itens que falhou, com espera crescente", async () => {
  let falhasRestantes = 3;

  const simulado = simularPncp({
    editais: [itemPncp("a")],
    itens: () => {
      if (falhasRestantes-- > 0)
        throw new Error("PNCP respondeu com status 500");

      return itensDoPregao;
    },
  });

  const { resultado, esperas } = await executar();

  expect(simulado.itens).toHaveBeenCalledTimes(4);
  expect(esperas).toEqual([250, 1000, 2000, 4000, 250]);
  expect(resultado).toMatchObject({ itens: 14, erros: 0 });
});

test("itens que não vêm nem repetindo: conta erro e tenta de novo na coleta seguinte", async () => {
  simularPncp({
    editais: [itemPncp("com-erro"), itemPncp("ok")],
    itens: ({ sequencial }) => {
      throw new Error(`PNCP respondeu com status 500 (${sequencial})`);
    },
  });

  const primeira = await executar();

  // Os editais ficam salvos mesmo sem os itens.
  expect(primeira.resultado).toMatchObject({ novos: 2, itens: 0, erros: 2 });
  expect(await editalSalvo("com-erro")).toMatchObject({
    detalhes_coletados_em: null,
  });

  const coletaRegistrada = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [primeira.resultado.coleta_id],
  });

  expect(coletaRegistrada.rows[0].detalhes_dos_erros[0]).toEqual({
    pagina: 1,
    numeroControlePNCP: PREFIXO + "com-erro",
    erro: "Itens e arquivos: PNCP respondeu com status 500 (7)",
  });

  // No dia seguinte o edital vem igual (inalterado), mas os itens ainda
  // estão faltando: a coleta busca de novo.
  const simulado = simularPncp({
    editais: [itemPncp("com-erro"), itemPncp("ok")],
    itens: itensSigilosos,
  });

  const segunda = await executar();

  expect(simulado.itens).toHaveBeenCalledTimes(2);
  expect(segunda.resultado).toMatchObject({
    inalterados: 2,
    itens: 2,
    erros: 0,
  });
  expect(await linhas("itens", "com-erro")).toHaveLength(1);
  expect((await editalSalvo("com-erro")).detalhes_coletados_em).toBeInstanceOf(
    Date,
  );
});

test("o registro da coleta conta os itens e os arquivos", async () => {
  simularPncp({
    editais: [itemPncp("a"), itemPncp("b")],
    itens: itensDoPregao,
    arquivos: arquivosDaDispensa,
  });

  const { resultado } = await executar();

  const registro = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [resultado.coleta_id],
  });

  expect(registro.rows[0]).toMatchObject({ novos: 2, itens: 28, arquivos: 8 });
  expect((await coleta.ultima()) ?? {}).toHaveProperty("itens");
});

test("o registro da coleta completa traz o modo e as medições das chamadas", async () => {
  simularPncp({ editais: [itemPncp("a")] });

  // A consulta de itens falha uma vez por tempo esgotado.
  pncp.buscarItens
    .mockRejectedValueOnce(
      Object.assign(new Error("tempo esgotado"), { name: "TimeoutError" }),
    )
    .mockResolvedValue([]);

  const { resultado } = await executar();

  // 1 página, 2 consultas de itens e 1 de arquivos.
  expect(resultado).toMatchObject({
    modo: "completa",
    chamadas: 4,
    recusas_429: 0,
    tempos_esgotados: 1,
    proxima_modalidade: null,
  });

  const registro = await database.query({
    text: "SELECT * FROM coletas WHERE id = $1;",
    values: [resultado.coleta_id],
  });

  expect(registro.rows[0]).toMatchObject({
    modo: "completa",
    chamadas: 4,
    tempos_esgotados: 1,
  });
});

test("item repetido na resposta do PNCP não derruba o salvamento", async () => {
  simularPncp({
    editais: [itemPncp("a")],
    itens: [itensDoPregao[0], { ...itensDoPregao[0], descricao: "repetido" }],
  });

  const { resultado } = await executar();

  expect(resultado).toMatchObject({ itens: 1, erros: 0 });
  expect((await linhas("itens", "a"))[0].descricao).toBe("repetido");
});

test("salvar o edital de novo sem mudança não apaga a marca de detalhes coletados", async () => {
  simularPncp({ editais: [itemPncp("a")] });
  await executar();

  expect(await edital.salvar(itemPncp("a"))).toBe("inalterado");
  expect((await editalSalvo("a")).detalhes_coletados_em).toBeInstanceOf(Date);
});

describe("ramos", () => {
  test("classifica o edital pelo objeto e pelos itens que acabou de salvar", async () => {
    simularPncp({
      editais: [
        itemPncp("pelos-itens", { objetoCompra: "Aquisição de bens comuns" }),
        itemPncp("pelo-objeto", { objetoCompra: "AQUISIÇÃO DE NOTEBOOKS" }),
      ],
      itens: ({ sequencial }) => itensDoPregao,
    });

    await executar();

    // Os dois recebem os itens de comida; o segundo também é de TI.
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

    expect((await editalSalvo("vago")).ramos).toEqual(["nao_classificado"]);
  });

  test("se os itens não vierem, classifica só pelo objeto e corrige na coleta seguinte", async () => {
    const editais = [itemPncp("a", { objetoCompra: "AQUISIÇÃO DE NOTEBOOKS" })];

    simularPncp({
      editais,
      itens: () => {
        throw new Error("PNCP respondeu com status 500");
      },
    });
    await executar();

    expect((await editalSalvo("a")).ramos).toEqual(["ti"]);

    simularPncp({ editais, itens: itensDoPregao });
    await executar();

    expect((await editalSalvo("a")).ramos).toEqual(["ti", "alimentacao"]);
  });
});
