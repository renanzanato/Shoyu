const infosimples = require("../../../infra/infosimples.js");

// Montadas a partir dos exemplos da documentação da Infosimples (ver
// docs/certidoes-automaticas.md), com datas e CNPJ de teste.
const FEDERAL = require("../../fixtures/infosimples/federal.json");
const FGTS = require("../../fixtures/infosimples/fgts.json");
const CNDT = require("../../fixtures/infosimples/cndt.json");
const ERRO_620 = require("../../fixtures/infosimples/erro-620.json");

const CNPJ = "26546841000192";
const TOKEN = "token-de-teste";

beforeEach(() => {
  process.env.INFOSIMPLES_TOKEN = TOKEN;
});

afterEach(() => {
  delete process.env.INFOSIMPLES_TOKEN;
  jest.restoreAllMocks();
});

function simularApi(corpo, { status = 200 } = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    if (corpo instanceof Error) throw corpo;

    return new Response(
      typeof corpo === "string" ? corpo : JSON.stringify(corpo),
      { status, headers: { "content-type": "application/json" } },
    );
  });
}

function comDados(resposta, campos) {
  return { ...resposta, data: [{ ...resposta.data[0], ...campos }] };
}

describe("configurada", () => {
  test("com o token no ambiente", () => {
    expect(infosimples.configurada()).toBe(true);
  });

  test("sem o token", () => {
    delete process.env.INFOSIMPLES_TOKEN;

    expect(infosimples.configurada()).toBe(false);
  });
});

describe("consultarCertidao", () => {
  test("chama o serviço certo com o token, o CNPJ e a segunda via, em formulário", async () => {
    const fetchSimulado = simularApi(FEDERAL);

    await infosimples.consultarCertidao("certidao_federal", CNPJ);

    const [url, opcoes] = fetchSimulado.mock.calls[0];
    const corpo = new URLSearchParams(opcoes.body);

    expect(url).toBe(
      "https://api.infosimples.com/api/v2/consultas/receita-federal/pgfn",
    );
    expect(opcoes.method).toBe("POST");
    expect(opcoes.headers["content-type"]).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(corpo.get("token")).toBe(TOKEN);
    expect(corpo.get("cnpj")).toBe(CNPJ);
    expect(corpo.get("preferencia_emissao")).toBe("2via");
    expect(Number(corpo.get("timeout"))).toBeGreaterThanOrEqual(15);
  });

  test.each([
    ["certidao_fgts", "caixa/regularidade"],
    ["certidao_trabalhista", "tribunal/tst/cndt"],
  ])("%p usa o serviço %p", async (documento, servico) => {
    const fetchSimulado = simularApi(
      documento === "certidao_fgts" ? FGTS : CNDT,
    );

    await infosimples.consultarCertidao(documento, CNPJ);

    expect(fetchSimulado.mock.calls[0][0]).toBe(
      `https://api.infosimples.com/api/v2/consultas/${servico}`,
    );
  });

  test("federal positiva com efeitos de negativa: regular, com a validade", async () => {
    simularApi(FEDERAL);

    expect(
      await infosimples.consultarCertidao("certidao_federal", CNPJ),
    ).toEqual({
      documento: "certidao_federal",
      code: 200,
      regular: true,
      tipo: "positiva_com_efeito_de_negativa",
      validade: "2027-05-09",
      emissao: "2026-11-10",
      codigo: "11AA.111A.1AA1.1A11",
      comprovante: "https://www.exemplo.com/comprovante",
      preco: 0.24,
    });
  });

  test("federal com validade prorrogada: vale a prorrogada", async () => {
    simularApi(comDados(FEDERAL, { validade_prorrogada: "30/06/2027" }));

    const certidao = await infosimples.consultarCertidao(
      "certidao_federal",
      CNPJ,
    );

    expect(certidao.validade).toBe("2027-06-30");
  });

  test("federal que não saiu negativa: irregular", async () => {
    simularApi(
      comDados(FEDERAL, {
        conseguiu_emitir_certidao_negativa: false,
        tipo: "Positiva",
      }),
    );

    expect(
      await infosimples.consultarCertidao("certidao_federal", CNPJ),
    ).toMatchObject({ regular: false, tipo: "positiva" });
  });

  test("FGTS regular: validade pelo fim do CRF", async () => {
    simularApi(FGTS);

    expect(
      await infosimples.consultarCertidao("certidao_fgts", CNPJ),
    ).toMatchObject({
      documento: "certidao_fgts",
      regular: true,
      tipo: "negativa",
      validade: "2026-12-16",
      emissao: "2026-11-17",
      codigo: "2026111111111111111111",
    });
  });

  test("FGTS irregular", async () => {
    simularApi(
      comDados(FGTS, { situacao: "IRREGULAR", validade_fim_data: "" }),
    );

    expect(
      await infosimples.consultarCertidao("certidao_fgts", CNPJ),
    ).toMatchObject({
      regular: false,
      tipo: "positiva",
      validade: null,
    });
  });

  test("CNDT negativa: regular", async () => {
    simularApi(CNDT);

    expect(
      await infosimples.consultarCertidao("certidao_trabalhista", CNPJ),
    ).toMatchObject({
      regular: true,
      tipo: "negativa",
      validade: "2027-05-16",
      emissao: "2026-11-18",
    });
  });

  test("CNDT positiva com efeito de negativa: regular", async () => {
    simularApi(
      comDados(CNDT, {
        conseguiu_emitir_certidao_negativa: false,
        consta: true,
        mensagem:
          "CERTIDÃO POSITIVA DE DÉBITOS TRABALHISTAS COM EFEITO DE NEGATIVA",
      }),
    );

    expect(
      await infosimples.consultarCertidao("certidao_trabalhista", CNPJ),
    ).toMatchObject({ regular: true, tipo: "positiva_com_efeito_de_negativa" });
  });

  test("CNDT positiva: irregular", async () => {
    simularApi(
      comDados(CNDT, {
        conseguiu_emitir_certidao_negativa: false,
        consta: true,
        mensagem: "CERTIDÃO POSITIVA DE DÉBITOS TRABALHISTAS",
      }),
    );

    expect(
      await infosimples.consultarCertidao("certidao_trabalhista", CNPJ),
    ).toMatchObject({ regular: false, tipo: "positiva" });
  });

  test("código de erro da Infosimples: sem certidão, com o código e o preço cobrado", async () => {
    simularApi(ERRO_620);

    expect(
      await infosimples.consultarCertidao("certidao_trabalhista", CNPJ),
    ).toEqual({
      documento: "certidao_trabalhista",
      code: 620,
      regular: null,
      tipo: null,
      validade: null,
      emissao: null,
      codigo: null,
      comprovante: null,
      preco: 0.24,
    });
  });

  test("documento que não é certidão automática: erro", async () => {
    await expect(
      infosimples.consultarCertidao("balanco", CNPJ),
    ).rejects.toThrow(/balanco/);
  });

  test("sem o token: ErroInfosimplesNaoConfigurada, sem chamar a API", async () => {
    delete process.env.INFOSIMPLES_TOKEN;
    const fetchSimulado = simularApi(FEDERAL);

    await expect(
      infosimples.consultarCertidao("certidao_federal", CNPJ),
    ).rejects.toBeInstanceOf(infosimples.ErroInfosimplesNaoConfigurada);
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  test.each([
    ["rede fora", new TypeError("fetch failed"), 200],
    ["HTTP 502", { erro: "gateway" }, 502],
    ["resposta que não é JSON", "<html>", 200],
  ])("%s: ErroInfosimplesIndisponivel", async (_, corpo, status) => {
    simularApi(corpo, { status });

    await expect(
      infosimples.consultarCertidao("certidao_federal", CNPJ),
    ).rejects.toBeInstanceOf(infosimples.ErroInfosimplesIndisponivel);
  });
});

test("DOCUMENTOS_AUTOMATICOS: as três certidões", () => {
  expect(infosimples.DOCUMENTOS_AUTOMATICOS).toEqual([
    "certidao_federal",
    "certidao_fgts",
    "certidao_trabalhista",
  ]);
});
