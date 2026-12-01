import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import rotaDoFunil from "pages/api/v1/minha-empresa/funil/index.js";
import itemDoFunil from "pages/api/v1/minha-empresa/funil/[id].js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";

const CNPJ = "26546841000192";
const OUTRO_CNPJ = "67112284000189";
const TELEFONES = ["+5500000000801", "+5500000000802"];
const EDITAIS = ["teste-funil-1/2026", "teste-funil-2/2026"];

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = ANY($1);",
    values: [EDITAIS],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function criarEditais() {
  const ids = [];

  for (const numero of EDITAIS) {
    const resultado = await database.query({
      text: `
        INSERT INTO editais (numero_controle_pncp, dados_pncp, objeto_compra, valor_total_estimado)
        VALUES ($1, '{}', $2, 48000)
        RETURNING id;
      `,
      values: [numero, `Objeto do ${numero}`],
    });
    ids.push(resultado.rows[0].id);
  }

  return ids;
}

async function entrar({ telefone = TELEFONES[0], comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

function mover(cookies, id, etapa) {
  return chamar(itemDoFunil, {
    metodo: "PUT",
    cookies,
    query: { id },
    body: { etapa },
  });
}

test("sem login: 401", async () => {
  const resposta = await chamar(rotaDoFunil);

  expect(resposta.status).toBe(401);
});

test("sem empresa escolhida: 409 na lista e 404 ao mover", async () => {
  const [editalId] = await criarEditais();
  const { cookies } = await entrar({ comEmpresa: false });

  expect((await chamar(rotaDoFunil, { cookies })).status).toBe(409);
  expect((await mover(cookies, editalId, "analisando")).status).toBe(404);
});

test("quero participar, avançar e não me interessa", async () => {
  const [primeiro, segundo] = await criarEditais();
  const { cookies } = await entrar();

  const vazio = await chamar(rotaDoFunil, { cookies });
  expect(vazio.status).toBe(200);
  expect(vazio.corpo.etapas.map(({ id }) => id)).toEqual([
    "analisando",
    "documentos",
    "proposta_enviada",
    "disputa",
    "habilitacao",
    "resultado",
  ]);
  expect(vazio.corpo.itens).toEqual([]);

  const entrou = await mover(cookies, primeiro, "analisando");
  expect(entrou.status).toBe(200);
  expect(entrou.corpo).toMatchObject({
    edital_id: primeiro,
    etapa: "analisando",
    objeto_compra: "Objeto do teste-funil-1/2026",
  });

  await mover(cookies, primeiro, "documentos");
  await mover(cookies, segundo, "descartado");

  const lista = await chamar(rotaDoFunil, { cookies });
  expect(lista.corpo.itens).toHaveLength(1);
  expect(lista.corpo.itens[0]).toMatchObject({
    edital_id: primeiro,
    etapa: "documentos",
  });
  // Os descartados vêm com os dados do edital, para a seção Descartados.
  expect(lista.corpo.descartados).toEqual([
    expect.objectContaining({
      edital_id: segundo,
      etapa: "descartado",
      objeto_compra: "Objeto do teste-funil-2/2026",
    }),
  ]);
});

test("Disputa e Habilitação são escolhidas à mão, e o item diz que foi a pessoa", async () => {
  const [editalId] = await criarEditais();
  const { cookies } = await entrar();

  const naDisputa = await mover(cookies, editalId, "disputa");
  expect(naDisputa.status).toBe(200);
  expect(naDisputa.corpo).toMatchObject({
    etapa: "disputa",
    movido_por: "pessoa",
    fonte: null,
    resultado: null,
  });

  await mover(cookies, editalId, "habilitacao");

  const lista = await chamar(rotaDoFunil, { cookies });
  expect(lista.corpo.etapas.find(({ id }) => id === "habilitacao")).toEqual({
    id: "habilitacao",
    nome: "Habilitação",
  });
  expect(lista.corpo.itens[0]).toMatchObject({
    etapa: "habilitacao",
    movido_por: "pessoa",
    fonte: null,
    divergente: false,
  });
});

test("tirar do funil devolve o edital para a lista", async () => {
  const [editalId] = await criarEditais();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "descartado");

  const removido = await chamar(itemDoFunil, {
    metodo: "DELETE",
    cookies,
    query: { id: editalId },
  });

  expect(removido.status).toBe(200);
  const lista = await chamar(rotaDoFunil, { cookies });
  expect(lista.corpo.descartados).toEqual([]);
  expect(lista.corpo.itens).toEqual([]);
});

test("etapa inválida: 400; edital que não existe: 404", async () => {
  const [editalId] = await criarEditais();
  const { cookies } = await entrar();

  expect((await mover(cookies, editalId, "ganhamos")).status).toBe(400);
  expect(
    (await mover(cookies, "00000000-0000-0000-0000-000000000000", "analisando"))
      .status,
  ).toBe(404);
  expect((await mover(cookies, "nao-e-uuid", "analisando")).status).toBe(404);
});

test("cada pessoa e cada empresa tem o seu funil", async () => {
  const [editalId] = await criarEditais();
  const maria = await entrar();
  const joao = await entrar({ telefone: TELEFONES[1] });

  await mover(maria.cookies, editalId, "analisando");

  expect(
    (await chamar(rotaDoFunil, { cookies: joao.cookies })).corpo.itens,
  ).toEqual([]);

  // Maria troca de empresa: o funil da outra fica guardado.
  await empresaModel.salvar(await empresaDaReceita(baixada));
  await empresaDoUsuario.confirmar(maria.conta.id, OUTRO_CNPJ);
  expect(
    (await chamar(rotaDoFunil, { cookies: maria.cookies })).corpo.itens,
  ).toEqual([]);

  await empresaDoUsuario.confirmar(maria.conta.id, CNPJ);
  expect(
    (await chamar(rotaDoFunil, { cookies: maria.cookies })).corpo.itens,
  ).toHaveLength(1);
});
