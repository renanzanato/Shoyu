const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/filtro.js");
const item = require("../../../../models/item.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-filtro-palavra-";

// Palavra que só existe nos editais deste teste. Toda busca leva ela junto,
// para os editais de verdade do banco de desenvolvimento não entrarem no
// resultado.
const MARCA = "zzmarcapalavra";

const DAQUI_A_10_DIAS = new Date(
  Date.now() + 10 * 24 * 60 * 60 * 1000,
).toISOString();

async function salvarEdital(nome, objeto, campos = {}) {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: `${objeto} ${MARCA}`,
    dataEncerramentoProposta: DAQUI_A_10_DIAS,
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    ...campos,
  });
}

async function salvarItens(nome, descricoes) {
  await item.substituirDoEdital(
    PREFIXO + nome,
    descricoes.map((descricao, indice) => ({
      numeroItem: indice + 1,
      descricao,
    })),
  );
  await edital.atualizarBusca(PREFIXO + nome);
}

// Nomes (sem o prefixo) dos editais encontrados pela palavra.
async function buscar(palavra) {
  const resultado = await filtro.buscar({ palavra: `${palavra} ${MARCA}` });

  return resultado.editais
    .map((encontrado) => encontrado.numero_controle_pncp.replace(PREFIXO, ""))
    .sort();
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(limpar);
afterAll(limpar);

test("“luva” encontra o edital de “LUVAS DE PROCEDIMENTO”; “notebook” não", async () => {
  await salvarEdital("luvas", "AQUISIÇÃO DE LUVAS DE PROCEDIMENTO");

  expect(await buscar("luva")).toEqual(["luvas"]);
  expect(await buscar("notebook")).toEqual([]);
});

test("ignora acento e maiúscula, nos dois sentidos", async () => {
  await salvarEdital("com-acento", "AQUISIÇÃO DE EQUIPAMENTOS DE INFORMÁTICA");
  await salvarEdital("sem-acento", "aquisicao de equipamentos de informatica");

  const osDois = ["com-acento", "sem-acento"];

  expect(await buscar("informatica")).toEqual(osDois);
  expect(await buscar("INFORMÁTICA")).toEqual(osDois);
  expect(await buscar("Aquisição")).toEqual(osDois);
});

test("busca também na descrição dos itens", async () => {
  await salvarEdital("alimentos", "Aquisição de bens comuns");
  await salvarItens("alimentos", [
    "BATATA, do reino, inglesa, de primeira",
    "CEBOLA, de primeira, branca",
  ]);
  await salvarEdital("outro", "Aquisição de bens comuns");

  expect(await buscar("batata")).toEqual(["alimentos"]);
  expect(await buscar("cebolas")).toEqual(["alimentos"]);
  expect(await buscar("bens comuns")).toEqual(["alimentos", "outro"]);
});

test("com mais de uma palavra, o edital precisa ter todas", async () => {
  await salvarEdital("luvas", "AQUISIÇÃO DE LUVAS DE PROCEDIMENTO");

  expect(await buscar("luva procedimento")).toEqual(["luvas"]);
  expect(await buscar("luva cirurgica")).toEqual([]);
});

test("as palavras podem estar uma no objeto e outra em um item", async () => {
  await salvarEdital("hospitalar", "MATERIAL HOSPITALAR");
  await salvarItens("hospitalar", ["Luva nitrílica, tamanho M"]);

  expect(await buscar("hospitalar luva")).toEqual(["hospitalar"]);
});

test("quebra de linha no texto do PNCP não atrapalha", async () => {
  await salvarEdital(
    "credenciamento",
    "CREDENCIAMENTO de Pessoas Jurídicas\r\nprestadores de serviços na área de TECNOLOGIA DA INFORMAÇÃO",
  );

  expect(await buscar("juridica prestador")).toEqual(["credenciamento"]);
  expect(await buscar("tecnologia informacao")).toEqual(["credenciamento"]);
});

test("acompanha as mudanças do edital e dos itens", async () => {
  await salvarEdital("a", "AQUISIÇÃO DE LUVAS");
  await salvarItens("a", ["Seringa descartável"]);

  expect(await buscar("luva")).toEqual(["a"]);
  expect(await buscar("seringa")).toEqual(["a"]);

  // O PNCP mudou o objeto e trocou os itens.
  await salvarEdital("a", "AQUISIÇÃO DE NOTEBOOKS", {
    dataAtualizacaoGlobal: "2026-10-01T09:00:00",
  });
  await salvarItens("a", ["Notebook 14 polegadas"]);

  expect(await buscar("luva")).toEqual([]);
  expect(await buscar("seringa")).toEqual([]);
  expect(await buscar("notebook")).toEqual(["a"]);
});

test("palavra só com conectivos (“de”, “para”) não encontra nada", async () => {
  await salvarEdital("luvas", "AQUISIÇÃO DE LUVAS DE PROCEDIMENTO");

  const resultado = await filtro.buscar({ palavra: "de para" });

  expect(resultado).toEqual({ total: 0, editais: [] });
});

test("a busca tem índice e usa a busca textual em português", async () => {
  const indices = await database.query(`
    SELECT indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'editais';
  `);

  expect(indices.rows.map((linha) => linha.indexdef)).toEqual(
    expect.arrayContaining([expect.stringMatching(/USING gin \(busca\)$/)]),
  );

  const lexemas = await database.query(`
    SELECT to_tsvector(
      'portuguese',
      texto_para_busca('LUVAS de INFORMÁTICA')
    )::text AS lexemas;
  `);

  // Radicais em português, sem acento, e sem o conectivo "de".
  expect(lexemas.rows[0].lexemas).toBe("'informat':3 'luv':1");
});

test("texto_para_busca leva ao singular os plurais que o Postgres não acerta", async () => {
  const resultado = await database.query(`
    SELECT texto_para_busca(
      'LICITAÇÕES, Pães e papéis; MATERIAIS hospitalares, lençóis, NOTEBOOKS, itens e kits. Mais leis das mães.'
    ) AS texto;
  `);

  // "hospitalares" fica para o radical do Postgres; "mais" e "leis" são
  // curtas demais para serem plural; "mães" não pode virar "mão".
  expect(resultado.rows[0].texto).toBe(
    "licitacao, pao e papel; material hospitalares, lencol, notebook, item e kit. mais leis das maes.",
  );
});

// O radical de português do Postgres não entende o plural de palavras
// estrangeiras ("notebooks", "kits", "toners"): a busca cuida disso.
test("plural de palavra estrangeira: “notebook” acha “NOTEBOOKS” e vice-versa", async () => {
  await salvarEdital("plural", "AQUISIÇÃO DE NOTEBOOKS, TONERS E KITS DE REDE");
  await salvarEdital("singular", "Aquisição de notebook, toner e kit de rede");

  const osDois = ["plural", "singular"];

  expect(await buscar("notebook")).toEqual(osDois);
  expect(await buscar("notebooks")).toEqual(osDois);
  expect(await buscar("NOTEBOOKS")).toEqual(osDois);
  expect(await buscar("toner")).toEqual(osDois);
  expect(await buscar("kits")).toEqual(osDois);
  expect(await buscar("kit notebooks")).toEqual(osDois);
});

test("o plural do português continua funcionando", async () => {
  await salvarEdital(
    "plural",
    "AQUISIÇÃO DE COMPUTADORES, PAPÉIS E BENS MÓVEIS",
  );

  expect(await buscar("computador")).toEqual(["plural"]);
  expect(await buscar("papel")).toEqual(["plural"]);
  expect(await buscar("bem movel")).toEqual(["plural"]);
});

test("plurais em -ções, -ães e -ais, com ou sem acento", async () => {
  await salvarEdital(
    "plural",
    "REFEICOES, PÃES E MATERIAIS PARA AS INSTALAÇÕES",
  );
  await salvarEdital("singular", "Refeição, pão e material para a instalacao");

  const osDois = ["plural", "singular"];

  expect(await buscar("refeição")).toEqual(osDois);
  expect(await buscar("refeicoes")).toEqual(osDois);
  expect(await buscar("pao")).toEqual(osDois);
  expect(await buscar("pães")).toEqual(osDois);
  expect(await buscar("materiais")).toEqual(osDois);
  expect(await buscar("instalação material")).toEqual(osDois);
});
