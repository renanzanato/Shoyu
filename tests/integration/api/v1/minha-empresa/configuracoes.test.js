import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import configuracoes from "pages/api/v1/minha-empresa/configuracoes.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// As Configurações da Empresa (issue #53): endereço, representante legal e
// dados bancários, que a página de proposta usa. O CPF é de mentira.
const CNPJ = "26546841000192";
const TELEFONES = ["+5500000000531", "+5500000000532"];

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function entrar({ telefone = TELEFONES[0], comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

function guardar(cookies, body) {
  return chamar(configuracoes, { metodo: "PUT", cookies, body });
}

const COMPLETAS = {
  endereco: {
    logradouro: "Rua das Flores",
    numero: "123",
    complemento: "Sala 4",
    bairro: "Centro",
    cep: "01310-100",
  },
  representante: { nome: "Maria da Silva", cpf: "529.982.247-25" },
  banco: { banco: "001", agencia: "1234-5", conta: "98765-0" },
};

// Como a API devolve: CEP e CPF só com os números.
const GUARDADAS = {
  endereco: { ...COMPLETAS.endereco, cep: "01310100" },
  representante: { nome: "Maria da Silva", cpf: "52998224725" },
  banco: COMPLETAS.banco,
};

test("sem entrar, nada feito", async () => {
  expect((await chamar(configuracoes)).status).toBe(401);
  expect((await guardar({}, COMPLETAS)).status).toBe(401);
});

test("sem empresa escolhida, não guarda", async () => {
  const { cookies } = await entrar({ comEmpresa: false });

  const resposta = await guardar(cookies, COMPLETAS);

  expect(resposta.status).toBe(409);
});

test("antes de guardar, as configurações vêm vazias", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(configuracoes, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ configuracoes: null });
});

test("guarda, mostra e edita endereço, representante e banco", async () => {
  const { cookies } = await entrar();

  const guardou = await guardar(cookies, COMPLETAS);

  expect(guardou.status).toBe(200);
  expect(guardou.corpo).toEqual({ configuracoes: GUARDADAS });
  expect((await chamar(configuracoes, { cookies })).corpo).toEqual({
    configuracoes: GUARDADAS,
  });

  const editada = {
    ...COMPLETAS,
    endereco: { ...COMPLETAS.endereco, numero: "200", complemento: "" },
  };
  await guardar(cookies, editada);

  expect(
    (await chamar(configuracoes, { cookies })).corpo.configuracoes,
  ).toEqual({
    ...GUARDADAS,
    endereco: { ...GUARDADAS.endereco, numero: "200", complemento: null },
  });
});

test("o que ficou em branco fica vazio, sem recusar", async () => {
  const { cookies } = await entrar();

  const resposta = await guardar(cookies, {
    representante: { nome: "Maria da Silva" },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.configuracoes).toEqual({
    endereco: {
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      cep: null,
    },
    representante: { nome: "Maria da Silva", cpf: null },
    banco: { banco: null, agencia: null, conta: null },
  });
});

test.each([
  ["CPF com dígito errado", { representante: { cpf: "52998224724" } }, /CPF/],
  ["CPF curto", { representante: { cpf: "123" } }, /CPF/],
  ["CEP curto", { endereco: { cep: "0131" } }, /CEP/],
  ["banco com letras", { banco: { banco: "BB" } }, /banco/i],
  ["agência longa", { banco: { agencia: "123456" } }, /agência/i],
  ["conta com letras", { banco: { conta: "abc" } }, /conta/i],
  [
    "banco sem a conta",
    { banco: { banco: "001", agencia: "1234", conta: "" } },
    /conta/i,
  ],
])("%s é recusado com o motivo", async (_, troca, motivo) => {
  const { cookies } = await entrar();
  const pedido = {
    endereco: { ...COMPLETAS.endereco, ...troca.endereco },
    representante: { ...COMPLETAS.representante, ...troca.representante },
    banco: { ...COMPLETAS.banco, ...troca.banco },
  };

  const resposta = await guardar(cookies, pedido);

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toMatch(motivo);
  expect((await chamar(configuracoes, { cookies })).corpo.configuracoes).toBe(
    null,
  );
});

test("outro Usuário com o mesmo CNPJ não vê nem muda", async () => {
  const dono = await entrar();
  await guardar(dono.cookies, COMPLETAS);
  const outro = await entrar({ telefone: TELEFONES[1] });

  expect(
    (await chamar(configuracoes, { cookies: outro.cookies })).corpo,
  ).toEqual({ configuracoes: null });
  await guardar(outro.cookies, {
    representante: { nome: "Outra Pessoa" },
  });
  expect(
    (await chamar(configuracoes, { cookies: dono.cookies })).corpo
      .configuracoes,
  ).toEqual(GUARDADAS);
});

test("saem quando a pessoa deixa de acompanhar a empresa", async () => {
  const { conta, cookies } = await entrar();
  await guardar(cookies, COMPLETAS);

  await empresaDoUsuario.sair(conta.id);
  expect((await chamar(configuracoes, { cookies })).status).toBe(409);
  await empresaDoUsuario.confirmar(conta.id, CNPJ);

  expect((await chamar(configuracoes, { cookies })).corpo.configuracoes).toBe(
    null,
  );
});

test.each([
  ["um texto no lugar do corpo", "endereco=Rua"],
  ["um grupo que não é objeto", { endereco: "Rua das Flores" }],
  ["uma lista", [COMPLETAS]],
])("%s é recusado, sem apagar o que está guardado", async (_, corpo) => {
  const { cookies } = await entrar();
  await guardar(cookies, COMPLETAS);

  const resposta = await guardar(cookies, corpo);

  expect(resposta.status).toBe(400);
  expect(
    (await chamar(configuracoes, { cookies })).corpo.configuracoes,
  ).toEqual(GUARDADAS);
});

test("outro método: 405", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(configuracoes, { metodo: "DELETE", cookies });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("GET, PUT");
});
