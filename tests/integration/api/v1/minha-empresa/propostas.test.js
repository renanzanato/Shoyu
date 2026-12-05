import database from "infra/database.js";
import edital from "models/edital.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import rascunhoDaProposta from "pages/api/v1/minha-empresa/propostas/[edital_id].js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import { semear } from "tests/semear-edital.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";

// O rascunho da Proposta (issue #57): um por Usuário e edital, guardado no
// servidor. O CPF é de mentira.
const CNPJ = "26546841000192";
const TELEFONES = ["+5500000000571", "+5500000000572"];
const NUMERO = "teste-rascunho-da-proposta-1";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

beforeEach(limpar);
afterAll(limpar);

// A empresa da Receita é EPP; `meEpp: false` a faz "demais" (porte 5).
async function entrar({
  telefone = TELEFONES[0],
  comEmpresa = true,
  meEpp = true,
} = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    const receita = meEpp
      ? ativa
      : { ...ativa, codigo_porte: 5, porte: "DEMAIS" };

    await empresaModel.salvar(await empresaDaReceita(receita));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

// O edital da dispensa tem os itens 1 e 2, sem benefício. `beneficios`
// muda o tipo de benefício de cada item (1 = exclusivo ME/EPP, 3 = cota).
async function semearEdital({ prazo, beneficios = {} } = {}) {
  const { id } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      ...(prazo ? { dataEncerramentoProposta: prazo } : {}),
    },
    {
      itens: itensDaDispensa.map((item) => ({
        ...item,
        tipoBeneficio: beneficios[item.numeroItem] ?? item.tipoBeneficio,
      })),
    },
  );

  return id;
}

function ler(cookies, editalId) {
  return chamar(rascunhoDaProposta, {
    cookies,
    query: { edital_id: editalId },
  });
}

function guardar(cookies, editalId, body) {
  return chamar(rascunhoDaProposta, {
    metodo: "PUT",
    cookies,
    query: { edital_id: editalId },
    body,
  });
}

// O "aprovo": guarda o rascunho que vem e aprova essa versão.
function aprovar(cookies, editalId, body) {
  return chamar(rascunhoDaProposta, {
    metodo: "POST",
    cookies,
    query: { edital_id: editalId },
    body,
  });
}

const DADOS = {
  endereco: "Rua das Flores, 123, Centro, CEP 01310-100",
  email: "contato@exemplo.com.br",
  telefone: "(11) 3000-0000",
  representante: "Maria da Silva",
  cpf: "529.982.247-25",
  banco: "Banco 001, agência 1234-5, conta 98765-0",
};

test("sem rascunho, a API devolve null", async () => {
  const id = await semearEdital();
  const { cookies } = await entrar();

  const resposta = await ler(cookies, id);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ rascunho: null });
});

test("guarda os preços e os dados, e devolve igual ao reabrir", async () => {
  const id = await semearEdital();
  const { cookies } = await entrar();

  const guardado = await guardar(cookies, id, {
    itens: [
      { numero_item: 1, preco: "R$ 1.234,50", marca: "Marca A" },
      { numero_item: 2, preco: 99.9 },
    ],
    dados: DADOS,
  });

  const esperado = {
    itens: [
      { numero_item: 1, preco: 1234.5, marca: "Marca A", piso: null },
      { numero_item: 2, preco: 99.9, marca: null, piso: null },
    ],
    dados: DADOS,
    aprovacao: null,
    envio: null,
  };

  expect(guardado.status).toBe(200);
  expect(guardado.corpo.rascunho).toEqual(esperado);
  expect((await ler(cookies, id)).corpo.rascunho).toEqual(esperado);
});

test("item sem preço nem marca sai do rascunho", async () => {
  const id = await semearEdital();
  const { cookies } = await entrar();

  const guardado = await guardar(cookies, id, {
    itens: [
      { numero_item: 1, preco: "", marca: "" },
      { numero_item: 2, preco: null, marca: "Só a marca" },
    ],
  });

  expect(guardado.corpo.rascunho.itens).toEqual([
    { numero_item: 2, preco: null, marca: "Só a marca", piso: null },
  ]);
});

describe("os quatro erros são recusados com o motivo", () => {
  test("item que não existe no edital", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const resposta = await guardar(cookies, id, {
      itens: [{ numero_item: 9, preco: 10 }],
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe("O item 9 não existe neste edital.");
  });

  test.each([[0], [-5], ["abc"], ["0,00"]])(
    "preço que não é maior que zero (%p)",
    async (preco) => {
      const id = await semearEdital();
      const { cookies } = await entrar();

      const resposta = await guardar(cookies, id, {
        itens: [{ numero_item: 2, preco }],
      });

      expect(resposta.status).toBe(400);
      expect(resposta.corpo.erro).toBe(
        "Confira o preço do item 2: ele precisa ser um valor maior que zero.",
      );
    },
  );

  test.each([
    [1, "exclusivo"],
    [3, "com cota"],
  ])(
    "item só de ME/EPP (benefício %p, %s) para empresa que não é",
    async (beneficio) => {
      const id = await semearEdital({ beneficios: { 1: beneficio } });
      const { cookies } = await entrar({ meEpp: false });

      const resposta = await guardar(cookies, id, {
        itens: [{ numero_item: 1, preco: 10 }],
      });

      expect(resposta.status).toBe(400);
      expect(resposta.corpo.erro).toBe(
        "O item 1 é só para ME e EPP, e a sua empresa não é: ele não pode ser cotado.",
      );
    },
  );

  test("prazo do edital vencido", async () => {
    const id = await semearEdital({ prazo: "2024-01-10T10:00:00" });
    const { cookies } = await entrar();

    const resposta = await guardar(cookies, id, {
      itens: [{ numero_item: 1, preco: 10 }],
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe(
      "O prazo de propostas deste edital já venceu: não dá mais para mudar a proposta.",
    );
  });
});

test("item só de ME/EPP: a EPP cota", async () => {
  const id = await semearEdital({ beneficios: { 1: 1, 2: 3 } });
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, id, {
    itens: [
      { numero_item: 1, preco: 10 },
      { numero_item: 2, preco: 20 },
    ],
  });

  expect(resposta.status).toBe(200);
});

test("só o dono lê e muda o rascunho", async () => {
  const id = await semearEdital();
  const dono = await entrar();
  const outro = await entrar({ telefone: TELEFONES[1] });

  await guardar(dono.cookies, id, { itens: [{ numero_item: 1, preco: 10 }] });
  await guardar(outro.cookies, id, { itens: [{ numero_item: 1, preco: 50 }] });

  expect((await ler(dono.cookies, id)).corpo.rascunho.itens).toEqual([
    { numero_item: 1, preco: 10, marca: null, piso: null },
  ]);
  expect((await ler(outro.cookies, id)).corpo.rascunho.itens).toEqual([
    { numero_item: 1, preco: 50, marca: null, piso: null },
  ]);
});

test("o rascunho sai quando o Usuário deixa a empresa", async () => {
  const id = await semearEdital();
  const { conta, cookies } = await entrar();

  await guardar(cookies, id, { itens: [{ numero_item: 1, preco: 10 }] });
  await empresaDoUsuario.sair(conta.id);
  await empresaDoUsuario.confirmar(conta.id, CNPJ);

  expect((await ler(cookies, id)).corpo).toEqual({ rascunho: null });
});

test("sem entrar, sem empresa, edital que não existe, outro método", async () => {
  const id = await semearEdital();
  const semEmpresa = await entrar({ comEmpresa: false });
  const { cookies } = await entrar({ telefone: TELEFONES[1] });

  expect((await ler({}, id)).status).toBe(401);
  expect((await guardar({}, id, {})).status).toBe(401);
  expect((await ler(semEmpresa.cookies, id)).status).toBe(409);
  expect((await guardar(semEmpresa.cookies, id, {})).status).toBe(409);
  expect(
    (await guardar(cookies, "00000000-0000-0000-0000-000000000000", {})).status,
  ).toBe(404);
  expect((await ler(cookies, "nao-e-uuid")).status).toBe(404);
  expect(
    (
      await chamar(rascunhoDaProposta, {
        metodo: "DELETE",
        cookies,
        query: { edital_id: id },
      })
    ).status,
  ).toBe(405);
});

test("corpo que não dá para ler: 400, nada apagado", async () => {
  const id = await semearEdital();
  const { cookies } = await entrar();

  await guardar(cookies, id, { itens: [{ numero_item: 1, preco: 10 }] });

  for (const body of ["texto", { itens: "x" }, { itens: [1] }, { dados: [] }]) {
    expect((await guardar(cookies, id, body)).status).toBe(400);
  }
  expect((await ler(cookies, id)).corpo.rascunho.itens).toHaveLength(1);
});

describe("Aprovação por versão da Proposta (issue #88)", () => {
  const PROPOSTA = {
    itens: [
      { numero_item: 1, preco: "R$ 10,00", marca: "Marca A" },
      { numero_item: 2, preco: 20 },
    ],
    dados: DADOS,
  };

  test("aprovar guarda a versão, e reabrir mostra aprovada", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const aprovado = await aprovar(cookies, id, PROPOSTA);
    const relido = await ler(cookies, id);

    const aprovacao = {
      aprovada: true,
      aprovado_em: expect.any(String),
      mudancas: [],
    };
    expect(aprovado.status).toBe(200);
    expect(aprovado.corpo.rascunho.aprovacao).toEqual(aprovacao);
    expect(relido.corpo.rascunho.aprovacao).toEqual(aprovacao);
    expect(relido.corpo.rascunho.itens).toEqual([
      { numero_item: 1, preco: 10, marca: "Marca A", piso: null },
      { numero_item: 2, preco: 20, marca: null, piso: null },
    ]);
  });

  test("guardar de novo a mesma versão não tira a Aprovação", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    const guardado = await guardar(cookies, id, PROPOSTA);

    expect(guardado.corpo.rascunho.aprovacao.aprovada).toBe(true);
  });

  test("mudar um preço ou um dado invalida a Aprovação, e diz o que mudou", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    const guardado = await guardar(cookies, id, {
      itens: [
        { numero_item: 1, preco: "R$ 11,00", marca: "Marca A" },
        { numero_item: 2, preco: 20, marca: "Marca B" },
      ],
      dados: { ...DADOS, email: "outro@exemplo.com.br", cpf: "" },
    });

    expect(guardado.corpo.rascunho.aprovacao).toEqual({
      aprovada: false,
      aprovado_em: expect.any(String),
      mudancas: [
        "o preço do item 1",
        "a marca do item 2",
        "o e-mail",
        "o CPF do representante",
      ],
    });
  });

  test("voltar ao que foi aprovado vale a Aprovação de novo", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    await guardar(cookies, id, { ...PROPOSTA, dados: {} });
    const voltou = await guardar(cookies, id, PROPOSTA);

    expect(voltou.corpo.rascunho.aprovacao.aprovada).toBe(true);
  });

  test("edital retificado no PNCP depois do aprovo invalida a Aprovação", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    await edital.salvar({
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      dataAtualizacaoGlobal: "2024-09-02T10:00:00",
    });

    expect((await ler(cookies, id)).corpo.rascunho.aprovacao).toEqual({
      aprovada: false,
      aprovado_em: expect.any(String),
      mudancas: ["o edital, que mudou no PNCP"],
    });
  });

  test("a empresa deixar de ser ME/EPP muda as declarações e invalida", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    await empresaModel.salvar(
      await empresaDaReceita({ ...ativa, codigo_porte: 5, porte: "DEMAIS" }),
    );

    expect((await ler(cookies, id)).corpo.rascunho.aprovacao.mudancas).toEqual([
      "as declarações",
    ]);
  });

  test("a razão social mudar na Receita invalida", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    await empresaModel.salvar(
      await empresaDaReceita({ ...ativa, razao_social: "OUTRA RAZAO LTDA" }),
    );

    expect((await ler(cookies, id)).corpo.rascunho.aprovacao.mudancas).toEqual([
      "a razão social ou o CNPJ da empresa",
    ]);
  });

  test("edital que mudou depois de a página abrir: recusa o aprovo", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();
    const abriuCom = "2024-08-21T18:26:49.000Z";
    const versaoAtual = (await edital.buscarPorId(id)).data_atualizacao_global;

    expect(new Date(versaoAtual).toISOString()).toBe(abriuCom);
    await edital.salvar({
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      dataAtualizacaoGlobal: "2024-09-02T10:00:00",
    });
    const resposta = await aprovar(cookies, id, {
      ...PROPOSTA,
      versao_do_edital: abriuCom,
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe(
      "O edital mudou no PNCP depois que você abriu a proposta. Recarregue a página para ver a versão nova e aprovar.",
    );
    expect((await ler(cookies, id)).corpo.rascunho).toBeNull();
  });

  test("com a versão do edital que a página abriu, aprova", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();
    const { data_atualizacao_global } = await edital.buscarPorId(id);

    const resposta = await aprovar(cookies, id, {
      ...PROPOSTA,
      versao_do_edital: data_atualizacao_global,
    });

    expect(resposta.corpo.rascunho.aprovacao.aprovada).toBe(true);
  });

  test("um novo aprovo vale para a versão nova", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    await aprovar(cookies, id, PROPOSTA);
    const novo = {
      ...PROPOSTA,
      dados: { ...DADOS, telefone: "(11) 4000-0000" },
    };
    await guardar(cookies, id, novo);
    const aprovado = await aprovar(cookies, id, novo);

    expect(aprovado.corpo.rascunho.aprovacao).toEqual({
      aprovada: true,
      aprovado_em: expect.any(String),
      mudancas: [],
    });
  });

  test("só o Usuário dono aprova o rascunho dele", async () => {
    const id = await semearEdital();
    const dono = await entrar();
    const outro = await entrar({ telefone: TELEFONES[1] });

    await guardar(dono.cookies, id, PROPOSTA);
    await aprovar(outro.cookies, id, PROPOSTA);

    expect((await ler(dono.cookies, id)).corpo.rascunho.aprovacao).toBeNull();
    expect((await aprovar({}, id, PROPOSTA)).status).toBe(401);
    expect((await ler(dono.cookies, id)).corpo.rascunho.aprovacao).toBeNull();
  });

  test("sem item com preço, não há o que aprovar", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const resposta = await aprovar(cookies, id, {
      itens: [{ numero_item: 1, marca: "Só a marca" }],
      dados: DADOS,
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe(
      "Cote pelo menos um item antes de aprovar a proposta.",
    );
    expect((await ler(cookies, id)).corpo.rascunho).toBeNull();
  });

  test("com o prazo vencido, não aprova", async () => {
    const id = await semearEdital({ prazo: "2024-01-10T10:00:00" });
    const { cookies } = await entrar();

    const resposta = await aprovar(cookies, id, PROPOSTA);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe(
      "O prazo de propostas deste edital já venceu: não dá mais para mudar a proposta.",
    );
  });
});

describe("Piso por item (issue #89)", () => {
  test("o Piso de cada item é guardado, como número ou como digitado", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const guardado = await guardar(cookies, id, {
      itens: [
        { numero_item: 1, preco: "R$ 10,00", piso: "R$ 8,50" },
        { numero_item: 2, preco: 20, piso: 20 },
      ],
    });

    expect(guardado.status).toBe(200);
    expect((await ler(cookies, id)).corpo.rascunho.itens).toEqual([
      { numero_item: 1, preco: 10, marca: null, piso: 8.5 },
      { numero_item: 2, preco: 20, marca: null, piso: 20 },
    ]);
  });

  test("Piso maior que o preço é recusado com o motivo", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const resposta = await guardar(cookies, id, {
      itens: [{ numero_item: 1, preco: 10, piso: "10,01" }],
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toBe(
      "O Piso do item 1 é maior que o preço: ele pode ser no máximo o preço.",
    );
  });

  test.each([[0], [-1], ["abc"]])(
    "Piso que não é maior que zero (%p) é recusado",
    async (piso) => {
      const id = await semearEdital();
      const { cookies } = await entrar();

      const resposta = await guardar(cookies, id, {
        itens: [{ numero_item: 1, preco: 10, piso }],
      });

      expect(resposta.status).toBe(400);
      expect(resposta.corpo.erro).toBe(
        "Confira o Piso do item 1: ele precisa ser um valor maior que zero.",
      );
    },
  );

  test("Piso sem preço fica guardado até o preço chegar", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();

    const guardado = await guardar(cookies, id, {
      itens: [{ numero_item: 1, piso: 5 }],
    });

    expect(guardado.corpo.rascunho.itens).toEqual([
      { numero_item: 1, preco: null, marca: null, piso: 5 },
    ]);
  });

  test("o Piso faz parte da versão aprovada: mudar invalida", async () => {
    const id = await semearEdital();
    const { cookies } = await entrar();
    const proposta = { itens: [{ numero_item: 1, preco: 10, piso: 8 }] };

    await aprovar(cookies, id, proposta);
    const guardado = await guardar(cookies, id, {
      itens: [{ numero_item: 1, preco: 10, piso: 9 }],
    });

    expect(guardado.corpo.rascunho.aprovacao).toEqual({
      aprovada: false,
      aprovado_em: expect.any(String),
      mudancas: ["o Piso do item 1"],
    });
  });
});
