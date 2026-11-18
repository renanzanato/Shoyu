const encaixe = require("../../../models/encaixe.js");

const AGORA = new Date("2026-11-18T12:00:00Z");

function daquiADias(dias) {
  return new Date(AGORA.getTime() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Empresa de saúde em São Paulo que procura luva.
const EMPRESA = {
  ramos: ["saude"],
  palavras_chave: ["luva"],
  uf_sigla: "SP",
  codigo_ibge: "3550308",
};

function edital(campos = {}) {
  return {
    ramos: ["saude"],
    objeto_compra: "Aquisição de material hospitalar",
    itens: [],
    unidade_uf_sigla: "SP",
    unidade_codigo_ibge: "3550308",
    data_encerramento_proposta: daquiADias(20),
    ...campos,
  };
}

function calcular(empresa, dados) {
  return encaixe.calcularEncaixe(empresa, dados, { agora: AGORA });
}

describe("palavrasNoEdital", () => {
  test("acha a palavra no objeto e nos itens, com plural, sem acento e sem caixa", () => {
    expect(
      encaixe.palavrasNoEdital(["luva", "seringa"], {
        objeto_compra: "Aquisição de LUVAS",
        itens: [
          { numero_item: 1, descricao: "Algodão" },
          { numero_item: 3, descricao: "Luva de procedimento, tamanho M" },
          { numero_item: 4, descricao: "Luva cirúrgica" },
        ],
      }),
    ).toEqual({
      noObjeto: ["luva"],
      nosItens: [
        {
          palavra: "luva",
          numero_item: 3,
          descricao: "Luva de procedimento, tamanho M",
        },
      ],
    });
  });

  test("palavra de duas palavras: as duas no mesmo trecho", () => {
    const achados = encaixe.palavrasNoEdital(["luva nitrílica"], {
      objeto_compra: "Luvas e máscaras nitrílicas",
      itens: [{ numero_item: 1, descricao: "Máscara" }],
    });

    expect(achados.noObjeto).toEqual(["luva nitrílica"]);
  });

  test("pedaço de outra palavra não conta", () => {
    expect(
      encaixe.palavrasNoEdital(["carne"], {
        objeto_compra: "Carneiro",
        itens: [],
      }),
    ).toEqual({ noObjeto: [], nosItens: [] });
  });
});

describe("calcularEncaixe", () => {
  test("caso perfeito: mesmo ramo, palavra no item, mesmo município, prazo longo -> 100", () => {
    const resultado = calcular(
      EMPRESA,
      edital({
        itens: [{ numero_item: 1, descricao: "Luva de procedimento" }],
      }),
    );

    expect(resultado).toEqual({
      nota: 100,
      detalhamento: { ramo: 40, palavras: 30, localizacao: 20, prazo: 10 },
    });
  });

  test("só o ramo bate, outra UF, prazo de 3 dias -> 45", () => {
    const resultado = calcular(
      EMPRESA,
      edital({
        unidade_uf_sigla: "MG",
        unidade_codigo_ibge: "3106200",
        data_encerramento_proposta: daquiADias(3),
      }),
    );

    expect(resultado).toEqual({
      nota: 45,
      detalhamento: { ramo: 40, palavras: 0, localizacao: 0, prazo: 5 },
    });
  });

  test("nada bate -> 0", () => {
    const resultado = calcular(
      EMPRESA,
      edital({ ramos: ["obras"], objeto_compra: "Pavimentação" }),
    );

    expect(resultado).toEqual({
      nota: 0,
      detalhamento: { ramo: 0, palavras: 0, localizacao: 0, prazo: 0 },
    });
  });

  test("mesma UF, outro município: 15", () => {
    const resultado = calcular(
      EMPRESA,
      edital({ unidade_codigo_ibge: "3509502" }),
    );

    expect(resultado.detalhamento.localizacao).toBe(15);
  });

  test("palavras: proporcional às palavras-chave achadas", () => {
    const empresa = { ...EMPRESA, palavras_chave: ["luva", "seringa", "gaze"] };

    const resultado = calcular(
      empresa,
      edital({ objeto_compra: "Luvas e seringas" }),
    );

    expect(resultado.detalhamento.palavras).toBe(20);
  });

  test("só a palavra bate (sem ramo): ainda entra", () => {
    const resultado = calcular(
      EMPRESA,
      edital({ ramos: ["obras"], objeto_compra: "Luva de raspa" }),
    );

    expect(resultado.detalhamento).toEqual({
      ramo: 0,
      palavras: 30,
      localizacao: 20,
      prazo: 10,
    });
    expect(resultado.nota).toBe(60);
  });

  test("exatamente 5 dias ainda é prazo viável", () => {
    const resultado = calcular(
      EMPRESA,
      edital({ data_encerramento_proposta: daquiADias(5) }),
    );

    expect(resultado.detalhamento.prazo).toBe(10);
  });

  test("edital sem prazo conta como prazo viável", () => {
    const resultado = calcular(
      EMPRESA,
      edital({ data_encerramento_proposta: null }),
    );

    expect(resultado.detalhamento.prazo).toBe(10);
  });

  test("edital encerrado não recebe nota", () => {
    expect(
      calcular(EMPRESA, edital({ data_encerramento_proposta: daquiADias(-1) })),
    ).toBeNull();
  });

  test("a nota é inteira, de 0 a 100, e é a soma do detalhamento", () => {
    const empresa = { ...EMPRESA, palavras_chave: ["luva", "seringa", "gaze"] };
    const casos = [
      edital({ objeto_compra: "Luvas" }),
      edital({ objeto_compra: "Luvas e gaze", unidade_uf_sigla: "RJ" }),
      edital({ ramos: [], objeto_compra: "Seringa" }),
      edital({ data_encerramento_proposta: daquiADias(1) }),
    ];

    for (const caso of casos) {
      const { nota, detalhamento } = calcular(empresa, caso);
      const soma = Object.values(detalhamento).reduce((a, b) => a + b, 0);

      expect(Number.isInteger(nota)).toBe(true);
      expect(nota).toBeGreaterThanOrEqual(0);
      expect(nota).toBeLessThanOrEqual(100);
      expect(soma).toBe(nota);
    }
  });

  test("edital ainda não classificado (ramos null) não quebra", () => {
    expect(calcular(EMPRESA, edital({ ramos: null })).detalhamento.ramo).toBe(
      0,
    );
  });
});

describe("pesos em config/encaixe.json", () => {
  afterEach(() => {
    jest.resetModules();
  });

  function comPesos(pesos) {
    let modulo;

    jest.isolateModules(() => {
      jest.doMock("../../../config/encaixe.json", () => pesos);
      modulo = require("../../../models/encaixe.js");
    });

    return modulo;
  }

  test("mudar um peso muda a nota, sem mexer na lógica", () => {
    const outro = comPesos({
      ramo: 50,
      palavras: 20,
      localizacao: { municipio: 20, uf: 15 },
      prazo: { diasViaveis: 5, viavel: 10, curto: 5 },
    });

    const resultado = outro.calcularEncaixe(
      EMPRESA,
      edital({
        unidade_uf_sigla: "MG",
        unidade_codigo_ibge: "3106200",
        data_encerramento_proposta: daquiADias(3),
      }),
      { agora: AGORA },
    );

    expect(resultado).toEqual({
      nota: 55,
      detalhamento: { ramo: 50, palavras: 0, localizacao: 0, prazo: 5 },
    });
  });

  test("pesos que passam de 100 são recusados ao carregar", () => {
    expect(() =>
      comPesos({
        ramo: 60,
        palavras: 30,
        localizacao: { municipio: 20, uf: 15 },
        prazo: { diasViaveis: 5, viavel: 10, curto: 5 },
      }),
    ).toThrow("Os pesos de config/encaixe.json somam 120; o máximo é 100.");
  });

  test("peso negativo é recusado", () => {
    expect(() =>
      comPesos({
        ramo: -10,
        palavras: 30,
        localizacao: { municipio: 20, uf: 15 },
        prazo: { diasViaveis: 5, viavel: 10, curto: 5 },
      }),
    ).toThrow("Peso negativo em config/encaixe.json: ramo.");
  });
});
