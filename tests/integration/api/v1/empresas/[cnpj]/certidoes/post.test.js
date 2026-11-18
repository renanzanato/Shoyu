import infosimples from "infra/infosimples.js";
import certidoes from "models/certidoes.js";
import consultarCertidoes from "pages/api/v1/empresas/[cnpj]/certidoes.js";

afterEach(() => {
  jest.restoreAllMocks();
});

// CNPJ com dígitos verificadores válidos.
const CNPJ = "26546841000192";

const RESULTADO = {
  certidoes: {
    certidao_fgts: {
      documento: "certidao_fgts",
      situacao: "regular",
      tipo: "negativa",
      validade: "2026-12-16",
      emissao: "2026-11-17",
      codigo: "2026111",
      comprovante: null,
      consultada_em: "2026-11-18T12:00:00.000Z",
    },
  },
  falhas: {
    certidao_federal:
      "O site oficial não respondeu agora. Tente de novo mais tarde.",
  },
};

async function chamar(cnpj, { metodo = "POST" } = {}) {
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

  await consultarCertidoes({ method: metodo, query: { cnpj } }, response);

  return resposta;
}

test("consulta as certidões da empresa e devolve as certidões e as falhas", async () => {
  const consultar = jest
    .spyOn(certidoes, "consultar")
    .mockResolvedValue(RESULTADO);

  const resposta = await chamar("26.546.841/0001-92");

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual(RESULTADO);
  expect(consultar).toHaveBeenCalledWith(CNPJ);
});

test("CNPJ inválido: 400, sem consultar", async () => {
  const consultar = jest.spyOn(certidoes, "consultar");

  const resposta = await chamar("123");

  expect(resposta.status).toBe(400);
  expect(consultar).not.toHaveBeenCalled();
});

test("empresa não cadastrada: 404", async () => {
  jest.spyOn(certidoes, "consultar").mockResolvedValue(null);

  const resposta = await chamar(CNPJ);

  expect(resposta.status).toBe(404);
  expect(resposta.corpo.erro).toMatch(/página inicial/);
});

test("sem o token da Infosimples: 503 com mensagem para a pessoa", async () => {
  jest
    .spyOn(certidoes, "consultar")
    .mockRejectedValue(new infosimples.ErroInfosimplesNaoConfigurada());

  const resposta = await chamar(CNPJ);

  expect(resposta.status).toBe(503);
  expect(resposta.corpo.erro).toMatch(/não está disponível/);
});

test("método que não é POST: 405", async () => {
  const resposta = await chamar(CNPJ, { metodo: "GET" });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.Allow).toBe("POST");
});

test("pede mais tempo ao servidor: o site oficial pode levar até 2 minutos", async () => {
  const { config } = await import("pages/api/v1/empresas/[cnpj]/certidoes.js");

  expect(config.maxDuration).toBeGreaterThanOrEqual(150);
});
