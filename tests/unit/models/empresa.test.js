const empresa = require("../../../models/empresa.js");

// Respostas reais da BrasilAPI, iguais às da Minha Receita (ver
// docs/fonte-de-cnpj.md).
const ativa = require("../../fixtures/brasilapi/ativa-26546841000192.json");
const baixada = require("../../fixtures/brasilapi/baixada-67112284000189.json");
const mei = require("../../fixtures/brasilapi/mei-27960132000111.json");

const MINHA_RECEITA = "https://minhareceita.org/";

// Simula a Minha Receita respondendo `dados` (ou o status, se for número).
function simularFonte(dados) {
  return jest.spyOn(global, "fetch").mockImplementation(async () =>
    typeof dados === "number"
      ? {
          ok: false,
          status: dados,
          headers: new Headers(),
          json: async () => ({}),
        }
      : {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => dados,
        },
  );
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

// A empresa no formato do Shoyu, pela consulta pública (a fonte simulada
// devolve o JSON da Receita).
async function daFonte(dados) {
  simularFonte(dados);
  return empresa.consultar(dados.cnpj);
}

describe("validarCnpj", () => {
  test.each([
    ["26546841000192", "26546841000192"],
    ["26.546.841/0001-92", "26546841000192"],
    [" 26.546.841/0001-92 ", "26546841000192"],
    ["12ABC34501DE35", "12ABC34501DE35"],
    ["12.abc.345/01de-35", "12ABC34501DE35"],
  ])("%p é válido e vira %p", (valor, limpo) => {
    expect(empresa.validarCnpj(valor)).toBe(limpo);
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
    const erro = capturar(() => empresa.validarCnpj(valor));

    expect(erro).toBeInstanceOf(empresa.ErroCnpjInvalido);
    expect(erro.message).toBe(`CNPJ ${valor} inválido: ${motivo}.`);
    expect(erro.cnpj).toBe(valor);
  });

  test.each([[null], [undefined], [26546841000192]])(
    "%p não é texto",
    (valor) => {
      const erro = capturar(() => empresa.validarCnpj(valor));

      expect(erro).toBeInstanceOf(empresa.ErroCnpjInvalido);
      expect(erro.message).toBe(
        `CNPJ ${valor} inválido: precisa ser um texto.`,
      );
    },
  );
});

describe("converter", () => {
  test("empresa ativa no formato do Shoyu", async () => {
    expect(await daFonte(ativa)).toEqual({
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
    expect((await daFonte(ativa)).cnaesSecundarios).toHaveLength(5);
  });

  test("empresa baixada", async () => {
    const convertida = await daFonte(baixada);

    expect(convertida.razaoSocial).toBe(
      "OBRACON COMERCIO DE MATERIAIS DE CONSTRUCAO LTDA",
    );
    expect(convertida.situacaoCadastralId).toBe(8);
    expect(convertida.situacaoCadastralNome).toBe("BAIXADA");
    expect(convertida.porteId).toBe(1);
    expect(convertida.porteNome).toBe("MICRO EMPRESA");
  });

  test("MEI sem nome fantasia", async () => {
    const convertida = await daFonte(mei);

    expect(convertida.nomeFantasia).toBeNull();
    expect(convertida.cnaePrincipalCodigo).toBe("4321500");
    expect(convertida.cnaePrincipalDescricao).toBe(
      "Instalação e manutenção elétrica",
    );
    expect(convertida.cnaesSecundarios).toEqual([
      {
        codigo: "4322301",
        descricao: "Instalações hidráulicas, sanitárias e de gás",
      },
    ]);
  });

  test("CNAE que começa com zero mantém os 7 dígitos", async () => {
    // A fonte manda o código como número e o zero da frente se perde:
    // 0600001 (extração de petróleo) chega como 600001.
    const convertida = await daFonte({
      ...ativa,
      cnae_fiscal: 600001,
      cnaes_secundarios: [{ codigo: 111301, descricao: "Cultivo de arroz" }],
    });

    expect(convertida.cnaePrincipalCodigo).toBe("0600001");
    expect(convertida.cnaesSecundarios[0].codigo).toBe("0111301");
  });

  test("CNAE 8888888 (atividade não informada) vira null", async () => {
    // Código que a Receita usa em empresas antigas sem atividade registrada,
    // como a 51888394000105.
    const convertida = await daFonte({
      ...baixada,
      cnae_fiscal: 8888888,
      cnae_fiscal_descricao: "Atividade Econônica não informada",
      cnaes_secundarios: [],
    });

    expect(convertida.cnaePrincipalCodigo).toBeNull();
    expect(convertida.cnaePrincipalDescricao).toBeNull();
    expect(convertida.cnaesSecundarios).toEqual([]);
  });

  test("campo que a fonte não mandou vira null, e todo campo existe", async () => {
    const convertida = await daFonte({ cnpj: "26546841000192" });

    expect(convertida).toEqual({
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

describe("estaAtiva", () => {
  test("empresa ATIVA pode licitar", async () => {
    expect((await daFonte(ativa)).podeLicitar).toBe(true);
    expect((await daFonte(mei)).podeLicitar).toBe(true);
  });

  test.each([
    [1, "NULA"],
    [3, "SUSPENSA"],
    [4, "INAPTA"],
    [8, "BAIXADA"],
    [null, null],
  ])("situação %p (%s) não pode licitar", async (codigo) => {
    const convertida = await daFonte({
      ...ativa,
      situacao_cadastral: codigo,
      descricao_situacao_cadastral: "ATIVA",
    });

    expect(convertida.podeLicitar).toBe(false);
  });

  test("decide pelo código, não pelo texto", async () => {
    const convertida = await daFonte({
      ...baixada,
      situacao_cadastral: 8,
      descricao_situacao_cadastral: "ATIVA",
    });

    expect(convertida.podeLicitar).toBe(false);
  });
});

describe("LGPD", () => {
  test("o converter não leva o quadro de sócios", async () => {
    const convertida = await daFonte(ativa);
    const texto = JSON.stringify(convertida);

    expect(ativa.qsa.length).toBeGreaterThan(0);
    expect(convertida).not.toHaveProperty("qsa");

    for (const socio of ativa.qsa) {
      expect(texto).not.toContain(socio.nome_socio);
      expect(texto).not.toContain(socio.cnpj_cpf_do_socio);
    }
  });
});

describe("consultar", () => {
  test("valida, busca na fonte e converte", async () => {
    simularFonte(ativa);

    expect(await empresa.consultar("26.546.841/0001-92")).toMatchObject({
      cnpj: "26546841000192",
      razaoSocial: "REI ASSISTENCIA LTDA",
      podeLicitar: true,
    });
  });

  test("chama a fonte com o CNPJ sem pontuação", async () => {
    const fetchSimulado = simularFonte(ativa);

    await empresa.consultar("26.546.841/0001-92");

    expect(fetchSimulado.mock.calls[0][0]).toBe(
      `${MINHA_RECEITA}26546841000192`,
    );
  });

  test("CNPJ alfanumérico vai em maiúsculas", async () => {
    const fetchSimulado = simularFonte(ativa);

    await empresa.consultar("12.abc.345/01de-35");

    expect(fetchSimulado.mock.calls[0][0]).toBe(
      `${MINHA_RECEITA}12ABC34501DE35`,
    );
  });

  test.each([
    ["123"],
    [""],
    ["265468410001922"],
    [null],
    ["26546841000193"],
    ["00000000000000"],
  ])("CNPJ %p inválido nem chega a chamar a fonte", async (valor) => {
    const fetchSimulado = simularFonte(ativa);

    await expect(empresa.consultar(valor)).rejects.toBeInstanceOf(
      empresa.ErroCnpjInvalido,
    );
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  test("CNPJ inexistente repassa o erro da fonte", async () => {
    simularFonte(404);

    await expect(empresa.consultar("11222333000181")).rejects.toBeInstanceOf(
      empresa.ErroCnpjNaoEncontrado,
    );
  });

  test("empresa baixada volta convertida, sem lançar erro", async () => {
    simularFonte(baixada);

    const convertida = await empresa.consultar("67112284000189");

    expect(convertida.podeLicitar).toBe(false);
    expect(convertida.situacaoCadastralNome).toBe("BAIXADA");
  });
});
