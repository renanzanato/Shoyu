const cnpj = require("../../../infra/cnpj.js");

// Respostas reais da BrasilAPI, iguais às da Minha Receita (ver
// docs/fonte-de-cnpj.md).
const ativa = require("../../fixtures/brasilapi/ativa-26546841000192.json");
const baixada = require("../../fixtures/brasilapi/baixada-67112284000189.json");
const mei = require("../../fixtures/brasilapi/mei-27960132000111.json");

const MINHA_RECEITA = "https://minhareceita.org/";
const BRASILAPI = "https://brasilapi.com.br/api/cnpj/v1/";

// Simula as duas fontes: `respostas` diz o que cada uma responde. Um objeto
// vira resposta 200 com ele; um número vira resposta com aquele status; um
// Error faz o fetch falhar (rede fora, tempo esgotado).
function simularFontes({ minhaReceita, brasilApi, retryAfter = null }) {
  return jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const resposta = url.startsWith(MINHA_RECEITA) ? minhaReceita : brasilApi;

    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return {
        ok: false,
        status: resposta,
        headers: new Headers(retryAfter ? { "retry-after": retryAfter } : {}),
        json: async () => ({ message: `erro ${resposta}` }),
      };
    }

    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => resposta,
    };
  });
}

function urlsChamadas(fetchSimulado) {
  return fetchSimulado.mock.calls.map(([url]) => url);
}

// Roda `funcao` e devolve o erro que ela lançou.
function capturar(funcao) {
  try {
    funcao();
  } catch (erro) {
    return erro;
  }

  throw new Error("A função não lançou erro.");
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("validarCnpj", () => {
  test.each([
    ["26546841000192", "26546841000192"],
    ["26.546.841/0001-92", "26546841000192"],
    [" 26.546.841/0001-92 ", "26546841000192"],
    ["12ABC34501DE35", "12ABC34501DE35"],
    ["12.abc.345/01de-35", "12ABC34501DE35"],
  ])("%p é válido e vira %p", (valor, limpo) => {
    expect(cnpj.validarCnpj(valor)).toBe(limpo);
  });

  test.each([
    ["26546841000193", "os dígitos verificadores não conferem"],
    ["26546841000182", "os dígitos verificadores não conferem"],
    ["12ABC34501DE36", "os dígitos verificadores não conferem"],
    ["00000000000000", "não pode ter todos os caracteres iguais"],
    ["11111111111111", "não pode ter todos os caracteres iguais"],
    ["123", "precisa ter 14 caracteres"],
    ["", "precisa ter 14 caracteres"],
    ["265468410001922", "precisa ter 14 caracteres"],
    ["2654684100019A", "os 2 últimos caracteres precisam ser números"],
    ["26546841#00192", "só pode ter letras, números e a pontuação . / -"],
  ])("%p é inválido: %s", (valor, motivo) => {
    const erro = capturar(() => cnpj.validarCnpj(valor));

    expect(erro).toBeInstanceOf(cnpj.ErroCnpjInvalido);
    expect(erro.message).toBe(`CNPJ ${valor} inválido: ${motivo}.`);
    expect(erro.cnpj).toBe(valor);
  });

  test.each([[null], [undefined], [26546841000192]])(
    "%p não é texto",
    (valor) => {
      const erro = capturar(() => cnpj.validarCnpj(valor));

      expect(erro).toBeInstanceOf(cnpj.ErroCnpjInvalido);
      expect(erro.message).toBe(
        `CNPJ ${valor} inválido: precisa ser um texto.`,
      );
    },
  );
});

describe("converter", () => {
  test("empresa ativa no formato da Shoyu", () => {
    expect(cnpj.converter(ativa)).toEqual({
      cnpj: "26546841000192",
      razaoSocial: "REI ASSISTENCIA LTDA",
      nomeFantasia: "REI ASSISTENCIA",
      cnaePrincipalCodigo: "4752100",
      cnaePrincipalDescricao: ativa.cnae_fiscal_descricao,
      cnaesSecundarios: ativa.cnaes_secundarios.map((cnae) => ({
        codigo: String(cnae.codigo),
        descricao: cnae.descricao,
      })),
      ufSigla: "SP",
      municipioNome: "SAO PAULO",
      codigoIbge: "3550308",
      situacaoCadastralId: 2,
      situacaoCadastralNome: "ATIVA",
      porteId: 3,
      porteNome: "EMPRESA DE PEQUENO PORTE",
      podeLicitar: true,
    });
    expect(cnpj.converter(ativa).cnaesSecundarios).toHaveLength(5);
  });

  test("empresa baixada", () => {
    const empresa = cnpj.converter(baixada);

    expect(empresa.razaoSocial).toBe(
      "OBRACON COMERCIO DE MATERIAIS DE CONSTRUCAO LTDA",
    );
    expect(empresa.situacaoCadastralId).toBe(8);
    expect(empresa.situacaoCadastralNome).toBe("BAIXADA");
    expect(empresa.porteId).toBe(1);
    expect(empresa.porteNome).toBe("MICRO EMPRESA");
  });

  test("MEI sem nome fantasia", () => {
    const empresa = cnpj.converter(mei);

    expect(empresa.nomeFantasia).toBeNull();
    expect(empresa.cnaePrincipalCodigo).toBe("4321500");
    expect(empresa.cnaePrincipalDescricao).toBe(
      "Instalação e manutenção elétrica",
    );
    expect(empresa.cnaesSecundarios).toEqual([
      {
        codigo: "4322301",
        descricao: "Instalações hidráulicas, sanitárias e de gás",
      },
    ]);
  });

  test("CNAE que começa com zero mantém os 7 dígitos", () => {
    // A fonte manda o código como número e o zero da frente se perde:
    // 0600001 (extração de petróleo) chega como 600001.
    const empresa = cnpj.converter({
      ...ativa,
      cnae_fiscal: 600001,
      cnaes_secundarios: [{ codigo: 111301, descricao: "Cultivo de arroz" }],
    });

    expect(empresa.cnaePrincipalCodigo).toBe("0600001");
    expect(empresa.cnaesSecundarios[0].codigo).toBe("0111301");
  });

  test("CNAE 8888888 (atividade não informada) vira null", () => {
    // Código que a Receita usa em empresas antigas sem atividade registrada,
    // como a 51888394000105.
    const empresa = cnpj.converter({
      ...baixada,
      cnae_fiscal: 8888888,
      cnae_fiscal_descricao: "Atividade Econônica não informada",
      cnaes_secundarios: [],
    });

    expect(empresa.cnaePrincipalCodigo).toBeNull();
    expect(empresa.cnaePrincipalDescricao).toBeNull();
    expect(empresa.cnaesSecundarios).toEqual([]);
  });

  test("campo que a fonte não mandou vira null, e todo campo existe", () => {
    const empresa = cnpj.converter({ cnpj: "26546841000192" });

    expect(empresa).toEqual({
      cnpj: "26546841000192",
      razaoSocial: null,
      nomeFantasia: null,
      cnaePrincipalCodigo: null,
      cnaePrincipalDescricao: null,
      cnaesSecundarios: [],
      ufSigla: null,
      municipioNome: null,
      codigoIbge: null,
      situacaoCadastralId: null,
      situacaoCadastralNome: null,
      porteId: null,
      porteNome: null,
      podeLicitar: false,
    });
  });
});

describe("empresa que não está ativa", () => {
  test("ativa pode licitar", () => {
    expect(cnpj.converter(ativa).podeLicitar).toBe(true);
  });

  test.each([
    [1, "NULA"],
    [3, "SUSPENSA"],
    [4, "INAPTA"],
    [8, "BAIXADA"],
  ])("situação %p (%s) não pode licitar", (codigo, descricao) => {
    const empresa = cnpj.converter({
      ...ativa,
      situacao_cadastral: codigo,
      descricao_situacao_cadastral: descricao,
    });

    expect(empresa.podeLicitar).toBe(false);
  });

  test("decide pelo código, não pelo texto", () => {
    const empresa = cnpj.converter({
      ...baixada,
      situacao_cadastral: 8,
      descricao_situacao_cadastral: "ATIVA",
    });

    expect(empresa.podeLicitar).toBe(false);
  });

  test("buscarEmpresa devolve a baixada sinalizada, sem lançar erro", async () => {
    simularFontes({ minhaReceita: baixada });

    const empresa = await cnpj.buscarEmpresa("67112284000189");

    expect(empresa.podeLicitar).toBe(false);
    expect(empresa.situacaoCadastralNome).toBe("BAIXADA");
  });
});

describe("buscarEmpresa", () => {
  test("devolve a empresa no formato do converter", async () => {
    simularFontes({ minhaReceita: ativa });

    const empresa = await cnpj.buscarEmpresa("26546841000192");

    expect(empresa).toEqual(cnpj.converter(ativa));
  });
});

describe("CNPJ pedido", () => {
  test("chama a Minha Receita com o CNPJ sem pontuação", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("26.546.841/0001-92");

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}26546841000192`,
    ]);
  });

  test("aceita o CNPJ alfanumérico, em maiúsculas", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("12.abc.345/01de-35");

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}12ABC34501DE35`,
    ]);
  });

  test.each([
    ["123"],
    [""],
    ["2654684100019"],
    ["265468410001922"],
    [null],
    ["26546841000193"],
    ["00000000000000"],
  ])("CNPJ %p inválido nem chega a chamar a fonte", async (valor) => {
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await expect(cnpj.buscarEmpresa(valor)).rejects.toBeInstanceOf(
      cnpj.ErroCnpjInvalido,
    );
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  test("CNPJ que a fonte recusa (400) é inválido", async () => {
    // A validação local deveria pegar antes; se a fonte discordar, vale ela.
    simularFontes({ minhaReceita: 400 });

    const erro = await cnpj.buscarEmpresa("11222333000181").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroCnpjInvalido);
    expect(erro.message).toBe(
      "CNPJ 11222333000181 inválido: a Receita Federal não aceitou.",
    );
  });
});

describe("CNPJ inexistente", () => {
  test("404 lança ErroCnpjNaoEncontrado", async () => {
    simularFontes({ minhaReceita: 404 });

    const erro = await cnpj.buscarEmpresa("11222333000181").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro.name).toBe("ErroCnpjNaoEncontrado");
    expect(erro.message).toBe(
      "CNPJ 11222333000181 não encontrado na Receita Federal.",
    );
    expect(erro.cnpj).toBe("11222333000181");
  });

  test("404 não tenta a BrasilAPI: a base das duas é a mesma", async () => {
    const fetchSimulado = simularFontes({ minhaReceita: 404 });

    await cnpj.buscarEmpresa("11222333000181").catch(() => {});

    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}11222333000181`,
    ]);
  });
});

describe("limite de uso", () => {
  test("429 na Minha Receita usa a BrasilAPI", async () => {
    const fetchSimulado = simularFontes({
      minhaReceita: 429,
      brasilApi: ativa,
    });

    const empresa = await cnpj.buscarEmpresa("26546841000192");

    expect(empresa.razaoSocial).toBe("REI ASSISTENCIA LTDA");
    expect(urlsChamadas(fetchSimulado)).toEqual([
      `${MINHA_RECEITA}26546841000192`,
      `${BRASILAPI}26546841000192`,
    ]);
  });

  test("429 nas duas lança ErroLimiteDeUso", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 429, retryAfter: "60" });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro).toBeInstanceOf(cnpj.ErroLimiteDeUso);
    expect(erro).not.toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro.name).toBe("ErroLimiteDeUso");
    expect(erro.message).toBe(
      "Limite de consultas de CNPJ estourado. Tente de novo em 60 segundos.",
    );
    expect(erro.segundosParaTentarDeNovo).toBe(60);
  });

  test("sem Retry-After a mensagem não promete prazo", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 429 });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro.message).toBe(
      "Limite de consultas de CNPJ estourado. Tente de novo mais tarde.",
    );
    expect(erro.segundosParaTentarDeNovo).toBeNull();
  });

  test("429 em uma e fora do ar na outra ainda é limite de uso", async () => {
    simularFontes({ minhaReceita: 429, brasilApi: 503 });

    await expect(cnpj.buscarEmpresa("26546841000192")).rejects.toBeInstanceOf(
      cnpj.ErroLimiteDeUso,
    );
  });
});

describe("fonte fora do ar", () => {
  test("503 na Minha Receita usa a BrasilAPI", async () => {
    simularFontes({ minhaReceita: 503, brasilApi: mei });

    const empresa = await cnpj.buscarEmpresa("27960132000111");

    expect(empresa.cnpj).toBe("27960132000111");
  });

  test("falha de rede na Minha Receita usa a BrasilAPI", async () => {
    simularFontes({
      minhaReceita: new TypeError("fetch failed"),
      brasilApi: baixada,
    });

    const empresa = await cnpj.buscarEmpresa("67112284000189");

    expect(empresa.situacaoCadastralId).toBe(8);
  });

  test("404 na BrasilAPI depois da Minha Receita fora do ar é inexistente", async () => {
    simularFontes({ minhaReceita: 503, brasilApi: 404 });

    await expect(cnpj.buscarEmpresa("11222333000181")).rejects.toBeInstanceOf(
      cnpj.ErroCnpjNaoEncontrado,
    );
  });

  test("as duas fora do ar lançam erro com o status, sem disfarçar de outro", async () => {
    simularFontes({ minhaReceita: 502, brasilApi: 503 });

    const erro = await cnpj.buscarEmpresa("26546841000192").catch((e) => e);

    expect(erro).not.toBeInstanceOf(cnpj.ErroCnpjNaoEncontrado);
    expect(erro).not.toBeInstanceOf(cnpj.ErroLimiteDeUso);
    expect(erro.message).toBe(
      "Consulta de CNPJ indisponível: Minha Receita respondeu 502, BrasilAPI respondeu 503.",
    );
    expect(erro.status).toBe(503);
  });

  test("desiste da chamada que passa de 10 segundos", async () => {
    const limite = new AbortController().signal;
    const timeout = jest.spyOn(AbortSignal, "timeout").mockReturnValue(limite);
    const fetchSimulado = simularFontes({ minhaReceita: ativa });

    await cnpj.buscarEmpresa("26546841000192");

    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(fetchSimulado.mock.calls[0][1]).toEqual({ signal: limite });
  });
});
