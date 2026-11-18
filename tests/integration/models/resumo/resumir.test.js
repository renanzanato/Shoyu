const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const ia = require("../../../../infra/ia.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const resumo = require("../../../../models/resumo.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-resumir-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Salva um edital aberto, com itens e detalhes coletados, e devolve o id.
async function criarEdital(nome, campos = {}) {
  const numero = PREFIXO + nome;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Aquisição de luvas de procedimento",
    dataEncerramentoProposta: daquiADias(10),
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    anoCompra: 2026,
    sequencialCompra: 1,
    valorTotalEstimado: 15000.5,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
    ...campos,
  });
  await item.substituirDoEdital(numero, [
    {
      numeroItem: 1,
      descricao: "Luva de procedimento M",
      quantidade: 1000,
      unidadeMedida: "Caixa",
    },
  ]);
  await edital.marcarDetalhesColetados(numero);

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return resultado.rows[0].id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

const RESPOSTA = {
  o_que_compra: "Luvas de procedimento para a rede municipal.",
  quantidade_principal: "1000 caixas de luva M",
};

function simularIa(...respostas) {
  let chamada = 0;

  jest.spyOn(ia, "configurada").mockReturnValue(true);

  return jest.spyOn(ia, "gerarJson").mockImplementation(async () => {
    const resposta = respostas[Math.min(chamada++, respostas.length - 1)];

    if (resposta instanceof Error) throw resposta;

    return { dados: resposta, modelo: "modelo-de-teste" };
  });
}

test("resume o edital pedido e devolve o resumo pelo id", async () => {
  const id = await criarEdital("um");
  const pedido = simularIa(RESPOSTA);

  const resumos = await resumo.resumirEditais([id]);

  expect(pedido).toHaveBeenCalledTimes(1);
  expect(resumos).toEqual({
    [id]: {
      ...RESPOSTA,
      valor: 15000.5,
      prazo: expect.any(String),
      onde: "Campinas/SP",
    },
  });
});

test("edital já resumido: devolve o guardado, sem chamar a IA", async () => {
  const id = await criarEdital("guardado");
  simularIa(RESPOSTA);
  await resumo.resumirEditais([id]);

  jest.restoreAllMocks();
  const pedido = simularIa(RESPOSTA);
  const resumos = await resumo.resumirEditais([id]);

  expect(pedido).not.toHaveBeenCalled();
  expect(resumos[id].o_que_compra).toBe(RESPOSTA.o_que_compra);
});

test("só os editais pedidos: os outros abertos ficam sem resumo", async () => {
  const pedido1 = await criarEdital("pedido");
  const outro = await criarEdital("outro");
  const chamadas = simularIa(RESPOSTA);

  await resumo.resumirEditais([pedido1]);

  expect(chamadas).toHaveBeenCalledTimes(1);

  const salvo = await database.query({
    text: "SELECT resumo FROM editais WHERE id = $1;",
    values: [outro],
  });

  expect(salvo.rows[0].resumo).toBeNull();
});

test("no máximo 20 por vez: os que passam ficam de fora", async () => {
  const ids = [];

  for (let n = 0; n < 21; n++) ids.push(await criarEdital(`muitos-${n}`));

  const pedido = simularIa(RESPOSTA);
  const resumos = await resumo.resumirEditais(ids);

  expect(pedido).toHaveBeenCalledTimes(20);
  expect(Object.keys(resumos)).toHaveLength(20);
  expect(resumos).not.toHaveProperty(ids[20]);
}, 30000);

test("sem a IA configurada: devolve só os que já têm resumo, sem chamar", async () => {
  const id = await criarEdital("sem-ia");
  const pedido = jest.spyOn(ia, "gerarJson");

  expect(await resumo.resumirEditais([id])).toEqual({ [id]: null });
  expect(pedido).not.toHaveBeenCalled();
});

test("IA recusa por limite (429): não espera, e o edital fica sem resumo", async () => {
  const id = await criarEdital("limite");
  simularIa(new ia.ErroLimiteDaIa(30));

  const inicio = Date.now();
  const resumos = await resumo.resumirEditais([id]);

  expect(Date.now() - inicio).toBeLessThan(5000);
  expect(resumos).toEqual({ [id]: null });
});

test("id inexistente ou que nem é id: ignorado", async () => {
  const id = await criarEdital("valido");
  simularIa(RESPOSTA);

  const resumos = await resumo.resumirEditais([
    id,
    "00000000-0000-4000-8000-000000000000",
    "nao-e-um-id",
  ]);

  expect(Object.keys(resumos)).toEqual([id]);
});
