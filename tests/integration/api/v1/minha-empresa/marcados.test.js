import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import minhaEmpresa from "pages/api/v1/minha-empresa/index.js";
import marcados from "pages/api/v1/minha-empresa/marcados.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

const CNPJ = "26546841000192";
const TELEFONES = ["+5500000000601", "+5500000000602"];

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

// Entra e, com `comEmpresa`, já escolhe a empresa.
async function entrar({ telefone = TELEFONES[0], comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { conta, cookies: { shoyu_sessao: token } };
}

const MARCADOS = {
  balanco: { tem: true, validade: null },
  certidao_estadual: { tem: true, validade: "2027-03-31" },
  contrato_social: { tem: false, validade: null },
  // Exigência fora do catálogo: a chave leva a descrição (models/prontidao.js).
  "outro:registro na anvisa": { tem: true, validade: null },
};

test("PUT preserva PDFs enviados no conjunto unificado devolvido", async () => {
  const { conta, cookies } = await entrar();
  await empresaDoUsuario.enviarDocumento(conta.id, {
    tipo: "balanco",
    arquivo: Buffer.from("%PDF-1.4 balanco"),
    nome: "balanco.pdf",
  });

  const resposta = await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: { alvaras: { tem: true, validade: null } } },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.marcados).toEqual({
    alvaras: { tem: true, validade: null },
    balanco: { tem: true, validade: null },
  });
});

test("PUT guarda as marcações e o GET da empresa devolve", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: MARCADOS },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ marcados: MARCADOS });

  const empresa = await chamar(minhaEmpresa, { cookies });

  expect(empresa.corpo.marcados).toEqual(MARCADOS);
});

test("PUT substitui a lista inteira", async () => {
  const { cookies } = await entrar();
  await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: MARCADOS },
  });

  const resposta = await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: { alvaras: { tem: true, validade: null } } },
  });

  expect(resposta.corpo.marcados).toEqual({
    alvaras: { tem: true, validade: null },
  });
});

test("sem sessão: 401", async () => {
  const resposta = await chamar(marcados, {
    metodo: "PUT",
    body: { marcados: MARCADOS },
  });

  expect(resposta.status).toBe(401);
});

test("sem empresa escolhida: 409", async () => {
  const { cookies } = await entrar({ comEmpresa: false });

  const resposta = await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: MARCADOS },
  });

  expect(resposta.status).toBe(409);
  expect(resposta.corpo.erro).toMatch(/empresa/i);
});

test.each([
  ["não é objeto", []],
  ["documento que não existe", { passaporte: { tem: true, validade: null } }],
  ["tem não é sim/não", { balanco: { tem: "sim", validade: null } }],
  [
    "validade fora do formato",
    { balanco: { tem: true, validade: "31/03/2027" } },
  ],
  [
    "validade que não existe",
    { balanco: { tem: true, validade: "2027-02-30" } },
  ],
  ["campo a mais", { balanco: { tem: true, validade: null, obs: "x" } }],
  ["outro: sem descrição", { "outro:": { tem: true, validade: null } }],
  [
    "outro: descrição enorme",
    { [`outro:${"a".repeat(501)}`]: { tem: true, validade: null } },
  ],
  [
    "marcações demais",
    Object.fromEntries(
      Array.from({ length: 501 }, (_, i) => [
        `outro:documento ${i}`,
        { tem: true, validade: null },
      ]),
    ),
  ],
])("marcações inválidas (%s): 400 e nada muda", async (_, invalidos) => {
  const { cookies } = await entrar();
  await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: MARCADOS },
  });

  const resposta = await chamar(marcados, {
    metodo: "PUT",
    cookies,
    body: { marcados: invalidos },
  });

  expect(resposta.status).toBe(400);

  const empresa = await chamar(minhaEmpresa, { cookies });

  expect(empresa.corpo.marcados).toEqual(MARCADOS);
});

test("as marcações de um usuário não aparecem para outro da mesma empresa", async () => {
  const primeiro = await entrar({ telefone: TELEFONES[0] });
  const segundo = await entrar({ telefone: TELEFONES[1] });
  await chamar(marcados, {
    metodo: "PUT",
    cookies: primeiro.cookies,
    body: { marcados: MARCADOS },
  });

  const resposta = await chamar(minhaEmpresa, { cookies: segundo.cookies });

  expect(resposta.corpo.empresa.cnpj).toBe(CNPJ);
  expect(resposta.corpo.marcados).toEqual({});
});

test("método não permitido: 405", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(marcados, { cookies });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("PUT");
});
