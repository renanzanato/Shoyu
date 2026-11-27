import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import minhaEmpresa from "pages/api/v1/minha-empresa/index.js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

// Respostas reais da BrasilAPI (ver docs/fonte-de-cnpj.md). Nenhum teste
// chama a fonte de verdade: o fetch é simulado.
import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";

const CNPJ_ATIVA = "26546841000192";
const CNPJ_BAIXADA = "67112284000189";
const TELEFONES = ["+5500000000501", "+5500000000502"];

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ_ATIVA, CNPJ_BAIXADA]],
  });
}

beforeEach(limpar);
afterEach(() => jest.restoreAllMocks());
afterAll(limpar);

async function entrar(telefone = TELEFONES[0]) {
  const conta = await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  return { conta, cookies: { shoyu_sessao: token } };
}

// A empresa já consultada antes (a busca da página inicial grava).
async function cadastrar(dados) {
  const { empresa } = await empresaModel.salvar(await empresaDaReceita(dados));

  return empresa;
}

function simularFonte(dados) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => dados,
  }));
}

describe("sem sessão", () => {
  test.each(["GET", "PUT", "DELETE"])("%s: 401", async (metodo) => {
    const resposta = await chamar(minhaEmpresa, {
      metodo,
      body: { cnpj: CNPJ_ATIVA },
    });

    expect(resposta.status).toBe(401);
    expect(resposta.corpo.erro).toMatch(/entre/i);
  });

  test("sessão vencida ou falsa também é 401", async () => {
    const resposta = await chamar(minhaEmpresa, {
      cookies: { shoyu_sessao: "token-que-nao-existe" },
    });

    expect(resposta.status).toBe(401);
  });
});

test("GET: usuário que ainda não escolheu empresa", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(minhaEmpresa, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.cabecalhos["cache-control"]).toBe("no-store");
  expect(resposta.corpo).toEqual({ empresa: null, aviso: null, marcados: {} });
});

test("PUT com empresa já cadastrada: liga ao usuário, sem consultar a fonte", async () => {
  const { cookies } = await entrar();
  await cadastrar(ativa);
  const fonte = jest.spyOn(global, "fetch");

  const resposta = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: "26.546.841/0001-92" },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.empresa.cnpj).toBe(CNPJ_ATIVA);
  expect(resposta.corpo.empresa.ramos[0]).toHaveProperty("nome");
  expect(resposta.corpo.marcados).toEqual({});
  expect(fonte).not.toHaveBeenCalled();

  const depois = await chamar(minhaEmpresa, { cookies });

  expect(depois.corpo.empresa.cnpj).toBe(CNPJ_ATIVA);
});

test("GET: devolve marcações manuais e PDFs enviados unificados (PDF prevalece)", async () => {
  const { conta, cookies } = await entrar();
  await cadastrar(ativa);
  await empresaDoUsuario.confirmar(conta.id, CNPJ_ATIVA);
  await empresaDoUsuario.guardarMarcados(conta.id, {
    alvaras: { tem: true, validade: "2027-05-01" },
    certidao_estadual: { tem: true, validade: "2026-10-01" },
  });
  await empresaDoUsuario.enviarDocumento(conta.id, {
    tipo: "balanco",
    arquivo: Buffer.from("%PDF-1.4 balanco"),
    nome: "balanco.pdf",
  });
  await empresaDoUsuario.enviarDocumento(conta.id, {
    tipo: "certidao_estadual",
    arquivo: Buffer.from("%PDF-1.4 estadual"),
    nome: "estadual.pdf",
    validade: "2027-08-15",
  });

  const resposta = await chamar(minhaEmpresa, { cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.marcados).toEqual({
    alvaras: { tem: true, validade: "2027-05-01" },
    certidao_estadual: { tem: true, validade: "2027-08-15" },
    balanco: { tem: true, validade: null },
  });
});

test("PUT: confirmar empresa já devolve marcações manuais e PDFs enviados unificados", async () => {
  const { conta, cookies } = await entrar();
  await cadastrar(ativa);
  await cadastrar(baixada);
  await empresaDoUsuario.confirmar(conta.id, CNPJ_ATIVA);
  await empresaDoUsuario.enviarDocumento(conta.id, {
    tipo: "balanco",
    arquivo: Buffer.from("%PDF-1.4 balanco"),
    nome: "balanco.pdf",
  });
  await empresaDoUsuario.confirmar(conta.id, CNPJ_BAIXADA);

  // Ao voltar a acompanhar CNPJ_ATIVA, o PUT já devolve o PDF guardado antes.
  const resposta = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: CNPJ_ATIVA },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.marcados).toEqual({
    balanco: { tem: true, validade: null },
  });
});

test("PUT com empresa nova: consulta a Receita e cadastra", async () => {
  const { cookies } = await entrar();
  simularFonte(ativa);

  const resposta = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: CNPJ_ATIVA },
  });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.empresa.cnpj).toBe(CNPJ_ATIVA);
  expect(await empresaModel.buscarPorCnpj(CNPJ_ATIVA)).not.toBeNull();
});

test("PUT com CNPJ inválido: 400 e nada muda", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: "11.111.111/1111-11" },
  });

  expect(resposta.status).toBe(400);

  const depois = await chamar(minhaEmpresa, { cookies });

  expect(depois.corpo.empresa).toBeNull();
});

test("trocar de empresa zera os documentos marcados", async () => {
  const { conta, cookies } = await entrar();
  await cadastrar(ativa);
  await cadastrar(baixada);
  await empresaDoUsuario.confirmar(conta.id, CNPJ_ATIVA);
  await empresaDoUsuario.guardarMarcados(conta.id, {
    balanco: { tem: true, validade: null },
  });

  const mesma = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: CNPJ_ATIVA },
  });

  expect(mesma.corpo.marcados).toEqual({
    balanco: { tem: true, validade: null },
  });

  const outra = await chamar(minhaEmpresa, {
    metodo: "PUT",
    cookies,
    body: { cnpj: CNPJ_BAIXADA },
  });

  expect(outra.corpo.empresa.cnpj).toBe(CNPJ_BAIXADA);
  expect(outra.corpo.aviso).toMatch(/não pode participar/);
  expect(outra.corpo.marcados).toEqual({});
});

test("DELETE: desliga a empresa e apaga as marcações", async () => {
  const { conta, cookies } = await entrar();
  await cadastrar(ativa);
  await empresaDoUsuario.confirmar(conta.id, CNPJ_ATIVA);
  await empresaDoUsuario.guardarMarcados(conta.id, {
    balanco: { tem: true, validade: null },
  });

  const resposta = await chamar(minhaEmpresa, { metodo: "DELETE", cookies });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ empresa: null, aviso: null, marcados: {} });
  expect(await empresaModel.buscarPorCnpj(CNPJ_ATIVA)).not.toBeNull();
});

test("cada usuário vê só a própria empresa", async () => {
  const primeiro = await entrar(TELEFONES[0]);
  const segundo = await entrar(TELEFONES[1]);
  await cadastrar(ativa);
  await empresaDoUsuario.confirmar(primeiro.conta.id, CNPJ_ATIVA);

  const resposta = await chamar(minhaEmpresa, { cookies: segundo.cookies });

  expect(resposta.corpo.empresa).toBeNull();
});

test("método não permitido: 405", async () => {
  const { cookies } = await entrar();

  const resposta = await chamar(minhaEmpresa, { metodo: "POST", cookies });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("GET, PUT, DELETE");
});
