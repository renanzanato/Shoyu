import { unzipSync } from "fflate";
import database from "infra/database.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import kit from "pages/api/v1/minha-empresa/kit.js";
import documento from "pages/api/v1/minha-empresa/documentos/[tipo].js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

const CNPJ = "26546841000192";
const TELEFONE = "+5500000000711";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM certidoes WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

beforeEach(limpar);
afterEach(() => jest.restoreAllMocks());
afterAll(limpar);

// Uma data a `dias` de hoje (AAAA-MM-DD, em Brasília).
function daquiA(dias) {
  const hoje = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return new Date(Date.parse(hoje) + dias * 86400000)
    .toISOString()
    .slice(0, 10);
}

function enviar(cookies, tipo, arquivo, validade) {
  return chamar(documento, {
    metodo: "PUT",
    cookies,
    query: { tipo, ...(validade ? { validade } : {}) },
    headers: { "content-type": "application/pdf" },
    corpoBruto: arquivo,
  });
}

// Uma certidão federal regular guardada, com o comprovante na Infosimples.
async function guardarCertidaoFederal(validade) {
  await database.query({
    text: `
      INSERT INTO certidoes (cnpj, documento, code, regular, tipo, validade,
        emissao, codigo, comprovante, preco, consultada_em)
      VALUES ($1, 'certidao_federal', 200, true, 'negativa', $2, $3, 'X1',
        'https://infosimples.test/comprovante.pdf', 0.22, now());
    `,
    values: [CNPJ, validade, daquiA(0)],
  });
}

// O fetch do comprovante devolve este PDF.
function simularComprovante(pdf) {
  jest
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(pdf, { status: 200 }));
}

async function nomesEConteudos(cookies) {
  const resposta = await chamar(kit, { cookies });
  expect(resposta.status).toBe(200);

  const arquivos = unzipSync(new Uint8Array(resposta.bruto));

  return Object.fromEntries(
    Object.entries(arquivos).map(([nome, bytes]) => [
      nome,
      Buffer.from(bytes).toString(),
    ]),
  );
}

async function entrar({ comEmpresa = true } = {}) {
  const conta = await usuario.entrarComTelefone(TELEFONE);
  const { token } = await sessao.criar(conta.id);

  if (comEmpresa) {
    await empresaModel.salvar(await empresaDaReceita(ativa));
    await empresaDoUsuario.confirmar(conta.id, CNPJ);
  }

  return { shoyu_sessao: token };
}

describe("GET /api/v1/minha-empresa/kit", () => {
  test("sem sessão: 401", async () => {
    expect((await chamar(kit)).status).toBe(401);
  });

  test("sem empresa escolhida: 409", async () => {
    const cookies = await entrar({ comEmpresa: false });

    expect((await chamar(kit, { cookies })).status).toBe(409);
  });

  test("sem documento guardado: 404", async () => {
    const cookies = await entrar();

    expect((await chamar(kit, { cookies })).status).toBe(404);
  });

  test("devolve um ZIP com os PDFs enviados, numerados pela ordem da lista", async () => {
    const cookies = await entrar();
    const contrato = Buffer.from("%PDF-1.4\ncontrato\n");

    const envio = await chamar(documento, {
      metodo: "PUT",
      cookies,
      query: { tipo: "contrato_social" },
      headers: { "content-type": "application/pdf" },
      corpoBruto: contrato,
    });
    expect(envio.status).toBe(200);

    const resposta = await chamar(kit, { cookies });

    expect(resposta.status).toBe(200);
    expect(resposta.cabecalhos["content-type"]).toBe("application/zip");

    const arquivos = unzipSync(new Uint8Array(resposta.bruto));
    const nomes = Object.keys(arquivos);

    expect(nomes).toHaveLength(1);
    expect(nomes[0]).toMatch(/^01 - Contrato social.*\.pdf$/);
    expect(Buffer.from(arquivos[nomes[0]])).toEqual(contrato);
  });

  test("certidão automática em dia entra no lugar do PDF vencido", async () => {
    const cookies = await entrar();
    const vencida = await enviar(
      cookies,
      "certidao_federal",
      Buffer.from("%PDF-1.4\nvencida\n"),
      daquiA(-10),
    );
    expect(vencida.status).toBe(200);
    await guardarCertidaoFederal(daquiA(90));
    simularComprovante("%PDF-1.4\nautomatica\n");

    const arquivos = await nomesEConteudos(cookies);

    expect(Object.keys(arquivos)).toEqual([
      "01 - Certidão federal (Receita Federal e PGFN).pdf",
    ]);
    expect(Object.values(arquivos)[0]).toContain("automatica");
  });

  test("sem nada em dia, o PDF vencido vai marcado no nome", async () => {
    const cookies = await entrar();
    await enviar(
      cookies,
      "certidao_federal",
      Buffer.from("%PDF-1.4\nvencida\n"),
      daquiA(-10),
    );

    const arquivos = await nomesEConteudos(cookies);

    expect(Object.keys(arquivos)).toEqual([
      "01 - Certidão federal (Receita Federal e PGFN) (vencido).pdf",
    ]);
  });

  test("comprovante fora do ar: o documento fica de fora", async () => {
    const cookies = await entrar();
    await guardarCertidaoFederal(daquiA(90));
    jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("", { status: 404 }));

    expect((await chamar(kit, { cookies })).status).toBe(404);
  });
});
