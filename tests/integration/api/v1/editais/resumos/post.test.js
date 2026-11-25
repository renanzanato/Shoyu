import { urlDeTeste } from "infra/ambiente-de-teste.js";
import resumo from "models/resumo.js";
import resumir from "pages/api/v1/editais/resumos.js";

afterEach(() => {
  jest.restoreAllMocks();
});

const ID = "0b9c8d7e-1234-4abc-8def-0123456789ab";

const RESUMO = {
  o_que_compra: "Luvas de procedimento.",
  quantidade_principal: null,
  valor: 100,
  prazo: null,
  onde: "Campinas/SP",
};

async function chamar(corpo, { metodo = "POST" } = {}) {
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
    json(corpoDaResposta) {
      resposta.corpo = JSON.parse(JSON.stringify(corpoDaResposta));
      return response;
    },
  };

  await resumir({ method: metodo, body: corpo }, response);

  return resposta;
}

test("resume os editais pedidos e devolve { resumos }", async () => {
  const resumirEditais = jest
    .spyOn(resumo, "resumirEditais")
    .mockResolvedValue({ [ID]: RESUMO });

  const resposta = await chamar({ ids: [ID] });

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toEqual({ resumos: { [ID]: RESUMO } });
  expect(resumirEditais).toHaveBeenCalledWith([ID]);
});

test.each([
  [{}],
  [{ ids: "um" }],
  [{ ids: [] }],
  [{ ids: Array.from({ length: 21 }, () => ID) }],
  [null],
])("pedido fora do formato (%p): 400, sem chamar a IA", async (corpo) => {
  const resumirEditais = jest.spyOn(resumo, "resumirEditais");

  const resposta = await chamar(corpo);

  expect(resposta.status).toBe(400);
  expect(resumirEditais).not.toHaveBeenCalled();
});

test("método que não é POST: 405", async () => {
  const resposta = await chamar({ ids: [ID] }, { metodo: "GET" });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.Allow).toBe("POST");
});

test("pelo servidor de verdade, a rota existe (não cai no /editais/<id>)", async () => {
  const resposta = await fetch(`${urlDeTeste()}/api/v1/editais/resumos`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids: [] }),
  });

  expect(resposta.status).toBe(400);
});
