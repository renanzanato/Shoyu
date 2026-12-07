import database from "infra/database.js";
import cron from "pages/api/v1/cron/index.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import historico from "pages/api/v1/minha-empresa/acoes-na-plataforma/index.js";
import rotaDaDisputa from "pages/api/v1/minha-empresa/disputa/[edital_id].js";
import rascunhoDaProposta from "pages/api/v1/minha-empresa/propostas/[edital_id].js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import { chamar } from "tests/rota.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";
import { semear } from "tests/semear-edital.js";

import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";

// A disputa (issue #93): na fase de lances, o Shoyu lê o melhor lance e a
// posição da empresa em cada item, e a pessoa muda o Piso, que vira na hora
// o valor final mínimo do lance automático no Compras.gov.br de mentira
// (tests/integration/plataforma-simulada.js). CPF e senha são de mentira.
jest.setTimeout(120_000);

const sim = usarSessaoSimulada({
  telefones: ["+5500000000931"],
  rotas: { credencial, sessaoNaPlataforma },
});

const NUMERO = "teste-disputa-1";
const COMPRA = "15591505001132026";
const LINK = `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=${COMPRA}`;

const PROPOSTA = {
  itens: [
    { numero_item: 1, preco: 1234.5, marca: "Marca A", piso: 1100.25 },
    { numero_item: 2, preco: 99.9 },
  ],
  dados: { email: "contato@exemplo.com.br" },
};

async function limparEditais() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

beforeEach(limparEditais);
afterEach(() => {
  delete process.env.CRON_SECRET;
});
afterAll(limparEditais);

async function lerASessaoPublica() {
  await database.query(
    "UPDATE sessoes_na_plataforma SET sessao_publica_lida_em = NULL;",
  );
  process.env.CRON_SECRET = "segredo-do-teste-93";
  const rodada = await chamar(cron, {
    headers: { authorization: "Bearer segredo-do-teste-93" },
    query: { modo: "sessao-publica" },
  });
  expect(rodada.status).toBe(200);
}

// A Proposta enviada pelo Shoyu e a compra em disputa: no item 1 a empresa
// está em 2º, no item 2 em 1º.
async function emDisputa() {
  const { conta, cookies } = await sim.entrarNoShoyu();
  await sim.primeiraEntrada(cookies);
  const { id: editalId } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      linkSistemaOrigem: LINK,
      dataEncerramentoProposta: "2099-12-31T10:00:00",
    },
    { itens: itensDaDispensa },
  );
  const compra = sim.plataforma.abrirCompra(COMPRA, {
    participantes: [sim.CNPJ],
    numero: "113/2026",
    itens: [
      { numero: 1, descricao: "Item 1" },
      { numero: 2, descricao: "Item 2" },
    ],
  });
  const enviada = await chamar(rascunhoDaProposta, {
    metodo: "POST",
    cookies,
    query: { edital_id: editalId },
    body: PROPOSTA,
  });
  expect(enviada.corpo.rascunho.envio.estado).toBe("enviada");

  compra.fase = "Em disputa";
  compra.lances[sim.CNPJ] = [
    {
      numero: 1,
      melhor: "1.150,00",
      meu: "1.200,00",
      posicao: 2,
      minimo: "1.100,25",
    },
    { numero: 2, melhor: "95,00", meu: "95,00", posicao: 1, minimo: "" },
  ];
  await lerASessaoPublica();

  return { conta, cookies, editalId, compra };
}

function lerDisputa(cookies, editalId) {
  return chamar(rotaDaDisputa, { cookies, query: { edital_id: editalId } });
}

function mudarPiso(cookies, editalId, body) {
  return chamar(rotaDaDisputa, {
    metodo: "PUT",
    cookies,
    query: { edital_id: editalId },
    body,
  });
}

async function acoes(cookies) {
  const { corpo } = await chamar(historico, { cookies });

  return corpo.acoes;
}

test("o painel mostra o melhor lance e a posição de cada item", async () => {
  const { cookies, editalId } = await emDisputa();

  const resposta = await lerDisputa(cookies, editalId);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.disputa.itens).toEqual([
    {
      numero_item: 1,
      melhor_lance: 1150,
      meu_lance: 1200,
      posicao: 2,
      piso: 1100.25,
      lido_em: expect.any(String),
    },
    {
      numero_item: 2,
      melhor_lance: 95,
      meu_lance: 95,
      posicao: 1,
      piso: null,
      lido_em: expect.any(String),
    },
  ]);
});

test("uma leitura nova tira o item que saiu da disputa", async () => {
  const { cookies, editalId, compra } = await emDisputa();

  compra.lances[sim.CNPJ] = [
    {
      numero: 1,
      melhor: "1.100,00",
      meu: "1.150,00",
      posicao: 2,
      minimo: "1.000,00",
    },
  ];
  await lerASessaoPublica();

  const resposta = await lerDisputa(cookies, editalId);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.disputa.itens).toEqual([
    {
      numero_item: 1,
      melhor_lance: 1100,
      meu_lance: 1150,
      posicao: 2,
      piso: 1100.25,
      lido_em: expect.any(String),
    },
  ]);
});

test("mudar o Piso troca o valor final mínimo na plataforma e entra no histórico", async () => {
  const { cookies, editalId } = await emDisputa();

  const resposta = await mudarPiso(cookies, editalId, {
    numero_item: 1,
    piso: "R$ 1.000,00",
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.disputa.itens[0]).toMatchObject({ piso: 1000 });
  expect(sim.plataforma.estado.minimosAlterados).toEqual([
    { compra: COMPRA, cnpj: sim.CNPJ, numero: 1, minimo: "1000,00" },
  ]);
  expect(
    (await acoes(cookies)).find(({ acao }) => acao === "mudou_o_piso"),
  ).toMatchObject({
    tem_tela: true,
    detalhe: "Item 1: valor final mínimo R$ 1000,00",
  });
  // A Proposta segue aprovada e enviada, agora com o Piso novo.
  const { corpo } = await chamar(rascunhoDaProposta, {
    cookies,
    query: { edital_id: editalId },
  });
  expect(corpo.rascunho.itens[0].piso).toBe(1000);
  expect(corpo.rascunho.aprovacao.aprovada).toBe(true);
  expect(corpo.rascunho.envio).toMatchObject({
    estado: "enviada",
    desatualizada: false,
  });
});

test("Piso maior que o lance atual da empresa é recusado com motivo", async () => {
  const { cookies, editalId } = await emDisputa();
  const antes = (await acoes(cookies)).length;

  const resposta = await mudarPiso(cookies, editalId, {
    numero_item: 1,
    piso: 1300,
  });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toBe(
    "O Piso de R$ 1.300,00 é maior que o seu lance atual no item 1 (R$ 1.200,00). O Piso precisa ser no máximo o seu lance.",
  );
  expect(sim.plataforma.estado.minimosAlterados).toEqual([]);
  expect((await acoes(cookies)).length).toBe(antes);
});

test("o lance da empresa baixou desde a leitura: a tela manda, e nada muda", async () => {
  const { cookies, editalId, compra } = await emDisputa();
  compra.lances[sim.CNPJ][0].meu = "1.050,00";

  const resposta = await mudarPiso(cookies, editalId, {
    numero_item: 1,
    piso: 1100,
  });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(
    /lance atual no item 1 \(R\$ 1\.050,00\)/,
  );
  expect(sim.plataforma.estado.minimosAlterados).toEqual([]);
});

test("item fora da disputa e Piso inválido são recusados", async () => {
  const { cookies, editalId } = await emDisputa();

  const fora = await mudarPiso(cookies, editalId, { numero_item: 3, piso: 10 });
  const zero = await mudarPiso(cookies, editalId, { numero_item: 1, piso: 0 });

  expect(fora.status).toBe(400);
  expect(fora.corpo.erro).toMatch(/não está na disputa/);
  expect(zero.status).toBe(400);
  expect(zero.corpo.erro).toMatch(/maior que zero/);
  expect(sim.plataforma.estado.minimosAlterados).toEqual([]);
});

test("antes da disputa, a disputa vem vazia", async () => {
  const { cookies } = await sim.entrarNoShoyu();
  const { id: editalId } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      linkSistemaOrigem: LINK,
    },
    { itens: itensDaDispensa },
  );

  const resposta = await lerDisputa(cookies, editalId);

  expect(resposta.corpo).toEqual({ disputa: null });
});
