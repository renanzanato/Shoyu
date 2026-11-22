const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const NUMERO_DE_TESTE = "teste-edital-salvar";

// Item no formato devolvido por /contratacoes/proposta do PNCP.
const itemPncp = {
  numeroControlePNCP: NUMERO_DE_TESTE,
  numeroCompra: "8",
  anoCompra: 2024,
  sequencialCompra: 128,
  processo: "152/2024",
  objetoCompra: "CREDENCIAMENTO de empresas de fonoaudiologia.",
  informacaoComplementar: "",
  srp: false,
  valorTotalEstimado: 190644.55,
  valorTotalHomologado: null,
  modalidadeId: 12,
  modalidadeNome: "Credenciamento",
  dataAberturaProposta: "2024-08-12T07:05:00",
  dataEncerramentoProposta: "2026-11-24T16:00:00",
  dataAtualizacao: "2026-09-30T10:39:48",
  dataAtualizacaoGlobal: "2026-09-30T10:39:54",
  linkSistemaOrigem: "https://www.itabera.sp.gov.br/portal/editais/0/1/2330",
  emendaParlamentar: null,
  orgaoEntidade: {
    cnpj: "46634374000160",
    esferaId: "M",
    razaoSocial: "MUNICIPIO DE ITABERA",
    poderId: "N",
  },
  unidadeOrgao: {
    ufNome: "São Paulo",
    ufSigla: "SP",
    municipioNome: "Itaberá",
    codigoUnidade: "1",
    nomeUnidade: "PREFEITURA MUNICIPAL DE ITABERÁ",
    codigoIbge: "3521705",
  },
  orgaoSubRogado: null,
  unidadeSubRogada: null,
  amparoLegal: {
    nome: "Lei 14.133/2021, Art. 1º, § 2º",
    descricao: "As contratações realizadas no exterior.",
    codigo: 80,
  },
  fontesOrcamentarias: [{ codigo: 1, nome: "Tesouro" }],
};

async function editaisDeTeste() {
  const resultado = await database.query({
    text: "SELECT * FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO_DE_TESTE],
  });

  return resultado.rows;
}

async function apagarEditalDeTeste() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO_DE_TESTE],
  });
}

beforeEach(apagarEditalDeTeste);
afterAll(apagarEditalDeTeste);

test("edital que ainda não existe: salva e devolve novo", async () => {
  expect(await edital.salvar(itemPncp)).toBe("novo");

  const salvos = await editaisDeTeste();

  expect(salvos).toHaveLength(1);
  expect(salvos[0]).toMatchObject({
    numero_controle_pncp: NUMERO_DE_TESTE,
    ano_compra: 2024,
    objeto_compra: "CREDENCIAMENTO de empresas de fonoaudiologia.",
    srp: false,
    // O pg devolve numeric como texto para não perder precisão.
    valor_total_estimado: "190644.55",
    valor_total_homologado: null,
    // 16h em Brasília são 19h em UTC.
    data_encerramento_proposta: new Date("2026-11-24T19:00:00Z"),
    data_atualizacao_global: new Date("2026-09-30T13:39:54Z"),
    orgao_cnpj: "46634374000160",
    unidade_uf_sigla: "SP",
    orgao_sub_rogado_cnpj: null,
    amparo_legal_codigo: 80,
    emenda_parlamentar: null,
    fontes_orcamentarias: [{ codigo: 1, nome: "Tesouro" }],
    // O JSON bruto fica como o PNCP mandou, sem as limpezas do converter.
    dados_pncp: itemPncp,
  });
});

test("salvar o mesmo edital duas vezes cria um registro só", async () => {
  expect(await edital.salvar(itemPncp)).toBe("novo");
  expect(await edital.salvar(itemPncp)).toBe("inalterado");

  expect(await editaisDeTeste()).toHaveLength(1);
});

test("data de atualização do PNCP mudou: atualiza e devolve atualizado", async () => {
  await edital.salvar(itemPncp);
  const [antes] = await editaisDeTeste();

  const itemAtualizado = {
    ...itemPncp,
    objetoCompra: "Objeto corrigido.",
    dataAtualizacaoGlobal: "2026-10-01T09:00:00",
  };

  expect(await edital.salvar(itemAtualizado)).toBe("atualizado");

  const salvos = await editaisDeTeste();

  expect(salvos).toHaveLength(1);
  expect(salvos[0].objeto_compra).toBe("Objeto corrigido.");
  expect(salvos[0].data_atualizacao_global).toEqual(
    new Date("2026-10-01T12:00:00Z"),
  );
  expect(salvos[0].dados_pncp).toEqual(itemAtualizado);
  expect(salvos[0].id).toBe(antes.id);
  expect(salvos[0].criado_em).toEqual(antes.criado_em);
  expect(salvos[0].atualizado_em > antes.atualizado_em).toBe(true);
});

test("data de atualização do PNCP igual: não mexe no registro", async () => {
  await edital.salvar(itemPncp);
  const [antes] = await editaisDeTeste();

  const resultado = await edital.salvar({
    ...itemPncp,
    objetoCompra: "Mudou, mas a data de atualização não.",
  });

  expect(resultado).toBe("inalterado");
  expect(await editaisDeTeste()).toEqual([antes]);
});

test("versão mais velha do PNCP (fora de ordem): não sobrescreve e devolve obsoleto", async () => {
  const maisNova = {
    ...itemPncp,
    objetoCompra: "Versão mais nova.",
    dataAtualizacaoGlobal: "2026-10-01T09:00:00",
  };
  await edital.salvar(maisNova);

  expect(await edital.salvar(itemPncp)).toBe("obsoleto");

  const [salvo] = await editaisDeTeste();
  expect(salvo.objeto_compra).toBe("Versão mais nova.");
  expect(salvo.data_atualizacao_global).toEqual(
    new Date("2026-10-01T12:00:00Z"),
  );
});

test("versão sem data de atualização não apaga a que tem", async () => {
  await edital.salvar(itemPncp);

  expect(
    await edital.salvar({ ...itemPncp, dataAtualizacaoGlobal: null }),
  ).toBe("obsoleto");

  const [salvo] = await editaisDeTeste();
  expect(salvo.data_atualizacao_global).toEqual(
    new Date("2026-09-30T13:39:54Z"),
  );
});

test("salvar ao mesmo tempo não duplica nem dá erro", async () => {
  const resultados = await Promise.all([
    edital.salvar(itemPncp),
    edital.salvar(itemPncp),
    edital.salvar(itemPncp),
  ]);

  expect(resultados.sort()).toEqual(["inalterado", "inalterado", "novo"]);
  expect(await editaisDeTeste()).toHaveLength(1);
});
