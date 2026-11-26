const minhaEmpresa = require("../../../models/minha-empresa.js");

// Simula o fetch do navegador. `rotas` diz o que cada "MÉTODO url" responde,
// como [status, corpo], ou um Error (a rede falhou).
function simularApi(rotas) {
  const chamadas = [];

  async function fetch(url, opcoes = {}) {
    const metodo = opcoes.method ?? "GET";
    chamadas.push({
      metodo,
      url,
      corpo: opcoes.body && JSON.parse(opcoes.body),
    });

    const resposta = rotas[`${metodo} ${url}`];

    if (resposta instanceof Error) throw resposta;

    const [status, corpo] = resposta;

    return { ok: status < 400, status, json: async () => corpo };
  }

  return { fetch, chamadas };
}

const EMPRESA = { cnpj: "12345678000195", razao_social: "EMPRESA LTDA" };
const MARCADOS = { balanco: { tem: true, validade: null } };

describe("carregar", () => {
  test("quem entrou e já escolheu a empresa", async () => {
    const { fetch } = simularApi({
      "GET /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: MARCADOS },
      ],
    });

    expect(await minhaEmpresa.carregar({ fetch })).toEqual({
      logado: true,
      empresa: EMPRESA,
      aviso: null,
      marcados: MARCADOS,
    });
  });

  test("quem não entrou (401)", async () => {
    const { fetch } = simularApi({
      "GET /api/v1/minha-empresa": [401, { erro: "Entre no Shoyu." }],
    });

    expect(await minhaEmpresa.carregar({ fetch })).toEqual({
      logado: false,
      empresa: null,
      aviso: null,
      marcados: {},
    });
  });

  test("rede fora: segue como quem não entrou, sem lançar", async () => {
    const { fetch } = simularApi({
      "GET /api/v1/minha-empresa": new Error("sem rede"),
    });

    expect((await minhaEmpresa.carregar({ fetch })).logado).toBe(false);
  });
});

describe("acompanhar", () => {
  test("escolhe a empresa pelo CNPJ", async () => {
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: {} },
      ],
    });

    const escolhida = await minhaEmpresa.acompanhar(EMPRESA.cnpj, { fetch });

    expect(chamadas).toEqual([
      {
        metodo: "PUT",
        url: "/api/v1/minha-empresa",
        corpo: { cnpj: EMPRESA.cnpj },
      },
    ]);
    expect(escolhida).toEqual({
      logado: true,
      empresa: EMPRESA,
      aviso: null,
      marcados: {},
    });
  });

  test("leva as marcações do navegador quando o servidor ainda não tem", async () => {
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: {} },
      ],
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: MARCADOS }],
    });

    const escolhida = await minhaEmpresa.acompanhar(EMPRESA.cnpj, {
      fetch,
      marcadosDoNavegador: MARCADOS,
    });

    expect(chamadas[1]).toEqual({
      metodo: "PUT",
      url: "/api/v1/minha-empresa/marcados",
      corpo: { marcados: MARCADOS },
    });
    expect(escolhida.marcados).toEqual(MARCADOS);
  });

  test("o servidor já tem marcações: as do navegador não sobrescrevem", async () => {
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: MARCADOS },
      ],
    });

    const escolhida = await minhaEmpresa.acompanhar(EMPRESA.cnpj, {
      fetch,
      marcadosDoNavegador: { alvaras: { tem: true, validade: null } },
    });

    expect(chamadas).toHaveLength(1);
    expect(escolhida.marcados).toEqual(MARCADOS);
  });

  test("descarta marcações inválidas do navegador antes de migrar para o servidor", async () => {
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: {} },
      ],
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: MARCADOS }],
    });

    const escolhida = await minhaEmpresa.acompanhar(EMPRESA.cnpj, {
      fetch,
      marcadosDoNavegador: {
        balanco: { tem: true, validade: "amanhã" },
        passaporte: { tem: true, validade: null },
        alvaras: "invalido",
      },
    });

    expect(chamadas[1]).toEqual({
      metodo: "PUT",
      url: "/api/v1/minha-empresa/marcados",
      corpo: { marcados: MARCADOS },
    });
    expect(escolhida.marcados).toEqual(MARCADOS);
  });

  test("erro da API: lança com a mensagem dela", async () => {
    const { fetch } = simularApi({
      "PUT /api/v1/minha-empresa": [401, { erro: "Entre no Shoyu." }],
    });

    await expect(
      minhaEmpresa.acompanhar(EMPRESA.cnpj, { fetch }),
    ).rejects.toThrow("Entre no Shoyu.");
  });
});

describe("guardarMarcados", () => {
  test("manda a lista inteira e devolve o que ficou guardado", async () => {
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: MARCADOS }],
    });

    expect(await minhaEmpresa.guardarMarcados(MARCADOS, { fetch })).toEqual(
      MARCADOS,
    );
    expect(chamadas[0].corpo).toEqual({ marcados: MARCADOS });
  });

  test("erro da API: lança", async () => {
    const { fetch } = simularApi({
      "PUT /api/v1/minha-empresa/marcados": [409, { erro: "Escolha." }],
    });

    await expect(
      minhaEmpresa.guardarMarcados(MARCADOS, { fetch }),
    ).rejects.toThrow("Escolha.");
  });
});

describe("situacao", () => {
  const minha = { logado: true, empresa: EMPRESA };

  test.each([
    ["ainda conferindo", undefined, EMPRESA.cnpj, "conferindo"],
    ["não entrou", { logado: false, empresa: null }, EMPRESA.cnpj, "anonimo"],
    ["é a dele", minha, EMPRESA.cnpj, "minha"],
    ["é outra", minha, "26546841000192", "outra"],
    [
      "ainda sem empresa",
      { logado: true, empresa: null },
      EMPRESA.cnpj,
      "outra",
    ],
  ])("%s", (_, estado, cnpj, esperado) => {
    expect(minhaEmpresa.situacao(estado, cnpj)).toBe(esperado);
  });
});

// O navegador guarda as marcações de quem não entrou no localStorage.
function simularLocalStorage(inicial = {}) {
  const dados = { ...inicial };

  global.localStorage = {
    getItem: (chave) => (chave in dados ? dados[chave] : null),
    setItem: (chave, valor) => {
      dados[chave] = String(valor);
    },
  };

  return dados;
}

describe("marcações de onde elas moram", () => {
  const OUTRO_CNPJ = "26546841000192";
  const DO_NAVEGADOR = { alvaras: { tem: true, validade: null } };
  const minha = { logado: true, empresa: EMPRESA, marcados: MARCADOS };

  afterEach(() => {
    delete global.localStorage;
  });

  test("lerMarcados: da empresa dele, as do Shoyu", () => {
    simularLocalStorage({
      [`shoyu:documentos:${EMPRESA.cnpj}`]: JSON.stringify(DO_NAVEGADOR),
    });

    expect(minhaEmpresa.lerMarcados(minha, EMPRESA.cnpj)).toEqual(MARCADOS);
  });

  test("lerMarcados: de outra empresa ou sem login, as do navegador", () => {
    simularLocalStorage({
      [`shoyu:documentos:${OUTRO_CNPJ}`]: JSON.stringify(DO_NAVEGADOR),
    });

    expect(minhaEmpresa.lerMarcados(minha, OUTRO_CNPJ)).toEqual(DO_NAVEGADOR);
    expect(
      minhaEmpresa.lerMarcados({ logado: false, empresa: null }, OUTRO_CNPJ),
    ).toEqual(DO_NAVEGADOR);
  });

  test("guardarOndeMora: da empresa dele, no Shoyu (e não no navegador)", async () => {
    const dados = simularLocalStorage();
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: DO_NAVEGADOR }],
    });

    await minhaEmpresa.guardarOndeMora(minha, EMPRESA.cnpj, DO_NAVEGADOR, {
      fetch,
    });

    expect(chamadas).toHaveLength(1);
    expect(dados).toEqual({});
  });

  test("guardarOndeMora: de outra empresa, no navegador, sem chamar a API", async () => {
    const dados = simularLocalStorage();
    const { fetch, chamadas } = simularApi({});

    await minhaEmpresa.guardarOndeMora(minha, OUTRO_CNPJ, DO_NAVEGADOR, {
      fetch,
    });

    expect(chamadas).toHaveLength(0);
    expect(JSON.parse(dados[`shoyu:documentos:${OUTRO_CNPJ}`])).toEqual(
      DO_NAVEGADOR,
    );
  });
});
