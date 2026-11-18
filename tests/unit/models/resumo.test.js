const resumo = require("../../../models/resumo.js");

// Um edital como sai da tabela editais.
const EDITAL = {
  objeto_compra: "Aquisição de luvas de procedimento para a rede municipal",
  orgao_razao_social: "MUNICIPIO DE CAMPINAS",
  unidade_municipio_nome: "Campinas",
  unidade_uf_sigla: "SP",
  valor_total_estimado: "15000.50",
  data_encerramento_proposta: new Date("2026-11-24T19:00:00Z"),
};

const ITENS = [
  {
    numero_item: 1,
    descricao: "Luva de procedimento, tamanho M",
    quantidade: "1000",
    unidade_medida: "Caixa",
  },
  {
    numero_item: 2,
    descricao: "Luva de procedimento, tamanho G",
    quantidade: "500",
    unidade_medida: "Caixa",
  },
];

describe("entradaDoEdital", () => {
  test("só dados públicos do edital: objeto, órgão, local e itens", () => {
    expect(resumo.entradaDoEdital(EDITAL, ITENS)).toEqual({
      objeto: "Aquisição de luvas de procedimento para a rede municipal",
      orgao: "MUNICIPIO DE CAMPINAS",
      local: "Campinas/SP",
      itens: [
        {
          numero: 1,
          descricao: "Luva de procedimento, tamanho M",
          quantidade: 1000,
          unidade: "Caixa",
        },
        {
          numero: 2,
          descricao: "Luva de procedimento, tamanho G",
          quantidade: 500,
          unidade: "Caixa",
        },
      ],
    });
  });

  test("valor e prazo não vão para a IA: eles vêm do banco", () => {
    const texto = JSON.stringify(resumo.entradaDoEdital(EDITAL, ITENS));

    expect(texto).not.toContain("15000");
    expect(texto).not.toContain("2026");
  });

  test("no máximo 30 itens", () => {
    const muitos = Array.from({ length: 45 }, (_, i) => ({
      numero_item: i + 1,
      descricao: `Item ${i + 1}`,
      quantidade: "1",
      unidade_medida: "Unidade",
    }));

    expect(resumo.entradaDoEdital(EDITAL, muitos).itens).toHaveLength(30);
  });
});

describe("validarResposta", () => {
  const entrada = resumo.entradaDoEdital(EDITAL, ITENS);

  test("resposta no formato: devolve os dois campos, limpos", () => {
    expect(
      resumo.validarResposta(
        {
          o_que_compra:
            "  Luvas de procedimento para a rede municipal de saúde.  ",
          quantidade_principal: "1000 caixas de luvas tamanho M",
        },
        entrada,
      ),
    ).toEqual({
      o_que_compra: "Luvas de procedimento para a rede municipal de saúde.",
      quantidade_principal: "1000 caixas de luvas tamanho M",
    });
  });

  test("quantidade principal pode ser null", () => {
    expect(
      resumo.validarResposta(
        { o_que_compra: "Luvas de procedimento.", quantidade_principal: null },
        entrada,
      ),
    ).toEqual({
      o_que_compra: "Luvas de procedimento.",
      quantidade_principal: null,
    });
  });

  test.each([
    ["não é objeto", null],
    ["lista", []],
    ["sem o_que_compra", { quantidade_principal: null }],
    ["o_que_compra vazio", { o_que_compra: "  ", quantidade_principal: null }],
    [
      "o_que_compra não é texto",
      { o_que_compra: 12, quantidade_principal: null },
    ],
    [
      "o_que_compra longo demais",
      { o_que_compra: "Luvas ".repeat(60), quantidade_principal: null },
    ],
    [
      "quantidade não é texto",
      { o_que_compra: "Luvas.", quantidade_principal: 1000 },
    ],
    [
      "mais de 3 frases",
      {
        o_que_compra: "Luvas. Para a rede. Municipal. De saúde.",
        quantidade_principal: null,
      },
    ],
    [
      "número que não está no edital (inventado)",
      {
        o_que_compra: "Luvas de procedimento.",
        quantidade_principal: "2000 caixas",
      },
    ],
    [
      "valor inventado",
      {
        o_que_compra: "Luvas de procedimento por R$ 15.000.",
        quantidade_principal: null,
      },
    ],
  ])("descarta: %s", (_, dados) => {
    expect(resumo.validarResposta(dados, entrada)).toBeNull();
  });
});

describe("montarResumo", () => {
  test("o que compra vem da IA; valor, prazo e local vêm do banco", () => {
    expect(
      resumo.montarResumo(
        {
          o_que_compra: "Luvas de procedimento.",
          quantidade_principal: "1000 caixas",
        },
        EDITAL,
      ),
    ).toEqual({
      o_que_compra: "Luvas de procedimento.",
      quantidade_principal: "1000 caixas",
      valor: 15000.5,
      prazo: "2026-11-24T19:00:00.000Z",
      onde: "Campinas/SP",
    });
  });

  test("sem valor ou prazo no banco, null", () => {
    const montado = resumo.montarResumo(
      { o_que_compra: "Luvas.", quantidade_principal: null },
      {
        ...EDITAL,
        valor_total_estimado: null,
        data_encerramento_proposta: null,
      },
    );

    expect(montado.valor).toBeNull();
    expect(montado.prazo).toBeNull();
  });
});

describe("motivoDaRecusa", () => {
  const entrada = resumo.entradaDoEdital(EDITAL, ITENS);

  test("resposta no formato: sem motivo", () => {
    expect(
      resumo.motivoDaRecusa(
        { o_que_compra: "Luvas de procedimento.", quantidade_principal: null },
        entrada,
      ),
    ).toBeNull();
  });

  test.each([
    [
      "o_que_compra longo demais",
      { o_que_compra: "Luvas ".repeat(60), quantidade_principal: null },
      /o_que_compra tem \d+ caracteres; o máximo é 200/,
    ],
    [
      "quantidade longa demais",
      { o_que_compra: "Luvas.", quantidade_principal: "caixa ".repeat(30) },
      /quantidade_principal tem \d+ caracteres; o máximo é 120/,
    ],
    [
      "mais de 3 frases",
      {
        o_que_compra: "Luvas. Para a rede. Municipal. De saúde.",
        quantidade_principal: null,
      },
      /4 frases; o máximo é 3/,
    ],
    [
      "número inventado",
      {
        o_que_compra: "Luvas de procedimento.",
        quantidade_principal: "2000 caixas",
      },
      /2000.*não aparece no edital/,
    ],
    ["fora do formato", { texto: "oi" }, /formato/],
  ])("explica: %s", (_, dados, motivo) => {
    expect(resumo.motivoDaRecusa(dados, entrada)).toMatch(motivo);
  });
});

describe("INSTRUCOES", () => {
  // A IA precisa saber os mesmos limites que a validação cobra; senão ela
  // escreve frases longas e a resposta é descartada.
  test("dizem os limites de caracteres que a validação cobra", () => {
    expect(resumo.INSTRUCOES).toContain("no máximo 200 caracteres");
    expect(resumo.INSTRUCOES).toContain("no máximo 120 caracteres");
  });
});

describe("opcoesPadrao", () => {
  const NOMES = [
    "RESUMOS_POR_EXECUCAO",
    "RESUMO_PAUSA_MS",
    "RESUMOS_SIMULTANEOS",
  ];
  const originais = {};

  beforeEach(() => {
    for (const nome of NOMES) {
      originais[nome] = process.env[nome];
      delete process.env[nome];
    }
  });

  afterEach(() => {
    for (const nome of NOMES) {
      if (originais[nome] === undefined) delete process.env[nome];
      else process.env[nome] = originais[nome];
    }
  });

  // Com a IA paga, não precisa da pausa do plano gratuito: 50 por lote, 5
  // ao mesmo tempo, sem pausa.
  test("sem variáveis: 50 por execução, 5 ao mesmo tempo, sem pausa", () => {
    expect(resumo.opcoesPadrao()).toEqual({
      limite: 50,
      pausaMs: 0,
      simultaneos: 5,
    });
  });

  test("as variáveis de ambiente mudam os padrões", () => {
    process.env.RESUMOS_POR_EXECUCAO = "200";
    process.env.RESUMO_PAUSA_MS = "100";
    process.env.RESUMOS_SIMULTANEOS = "2";

    expect(resumo.opcoesPadrao()).toEqual({
      limite: 200,
      pausaMs: 100,
      simultaneos: 2,
    });
  });
});
