import { execSync } from "node:child_process";
import database from "infra/database.js";
import ia from "infra/ia.js";
import edital from "models/edital.js";
import exigencias from "models/exigencias.js";
import lerExigencias from "pages/api/v1/editais/[id]/exigencias.js";

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const NUMERO = "teste-api-exigencias-1";

const LIDAS = {
  situacao: "lidas",
  mensagem: null,
  arquivo: { titulo: "edital.pdf", url: "https://pncp.gov.br/x", no_zip: null },
  exigencias: [
    {
      categoria: "fiscal",
      descricao: "Certidão negativa de débitos federais.",
      trecho: "Certidão Negativa de Débitos relativos aos Tributos Federais",
      pagina: 3,
    },
  ],
  modelo: "modelo-de-teste",
  lidas_em: "2026-11-18T12:00:00.000Z",
};

async function criarEdital() {
  await edital.salvar({
    numeroControlePNCP: NUMERO,
    objetoCompra: "Aquisição de luvas",
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
  });

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });

  return resultado.rows[0].id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

async function chamar(id, { metodo = "POST" } = {}) {
  const resposta = { status: null, corpo: null, cabecalhos: {} };

  const response = {
    setHeader(nome, valor) {
      resposta.cabecalhos[nome] = valor;
      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
  };

  await lerExigencias({ method: metodo, query: { id } }, response);

  return resposta;
}

test("devolve as exigências lidas", async () => {
  const id = await criarEdital();
  const ler = jest.spyOn(exigencias, "ler").mockResolvedValue(LIDAS);

  const resposta = await chamar(id);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual(LIDAS);
  expect(ler).toHaveBeenCalledWith(id);
});

test("edital inexistente: 404", async () => {
  const resposta = await chamar("00000000-0000-4000-8000-000000000000");

  expect(resposta.status).toBe(404);
  expect(resposta.corpo).toEqual({ erro: "Edital não encontrado." });
});

test.each([
  [new ia.ErroIaNaoConfigurada(), /não está disponível/],
  [new ia.ErroLimiteDaIa(30), /muitos pedidos/],
  [new ia.ErroIaIndisponivel("A IA respondeu 500.", 500), /Tente de novo/],
])("erro da IA (%p): 503 com mensagem para a pessoa", async (erro, texto) => {
  const id = await criarEdital();
  jest.spyOn(exigencias, "ler").mockRejectedValue(erro);

  const resposta = await chamar(id);

  expect(resposta.status).toBe(503);
  expect(resposta.corpo.erro).toMatch(texto);
});

test("método que não é POST: 405", async () => {
  const id = await criarEdital();

  const resposta = await chamar(id, { metodo: "GET" });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.Allow).toBe("POST");
});

test("pede mais tempo ao servidor: ler um edital longo leva até minutos", async () => {
  const { config } = await import("pages/api/v1/editais/[id]/exigencias.js");

  expect(config.maxDuration).toBeGreaterThanOrEqual(240);
});
