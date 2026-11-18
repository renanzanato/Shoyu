const exigencias = require("../../../models/exigencias.js");

// Texto de um edital como sai do PDF: quebras de linha no meio da frase,
// palavra hifenizada na quebra e uma frase que passa de uma página para a
// outra.
const PAGINAS = [
  "EDITAL DE PREGÃO ELETRÔNICO Nº 12/2026\n" +
    "8. DA HABILITAÇÃO\n" +
    "8.1. Certidão Negativa de Débitos relativos aos Tributos Federais e à\n" +
    "Dívida Ativa da União.\n" +
    "8.2. Atestado de capacidade técnica que comprove o fornecimento de luvas em quantidade compatível com o objeto.",
  "8.3. Balanço patrimonial do último exercício social, já exigível e apresentado na forma da lei.\n" +
    "8.4. Prova de regularidade relativa ao Fundo de Garantia por Tempo de Servi-\n" +
    "ço (FGTS).\n" +
    "9. A licitante deverá enviar amostra do produto",
  "no prazo de 5 dias úteis após a convocação.",
];

function exigencia(campos = {}) {
  return {
    categoria: "fiscal",
    documento: "certidao_federal",
    descricao: "Certidão negativa de débitos federais.",
    trecho:
      "Certidão Negativa de Débitos relativos aos Tributos Federais e à Dívida Ativa da União",
    ...campos,
  };
}

describe("validarResposta", () => {
  test("guarda as exigências com o trecho e a página onde ele está", () => {
    const resultado = exigencias.validarResposta(
      {
        traz_exigencias: true,
        exigencias: [
          exigencia(),
          exigencia({
            categoria: "economica",
            documento: "balanco",
            descricao: "Balanço patrimonial do último ano.",
            trecho: "Balanço patrimonial do último exercício social",
          }),
        ],
      },
      PAGINAS,
    );

    expect(resultado).toEqual({
      traz_exigencias: true,
      exigencias: [
        { ...exigencia(), pagina: 1 },
        {
          categoria: "economica",
          documento: "balanco",
          descricao: "Balanço patrimonial do último ano.",
          trecho: "Balanço patrimonial do último exercício social",
          pagina: 2,
        },
      ],
      recusadas: [],
    });
  });

  test("aceita o trecho com outra pontuação, maiúsculas, acentos e quebra de linha", () => {
    const resultado = exigencias.validarResposta(
      {
        traz_exigencias: true,
        exigencias: [
          exigencia({
            categoria: "fiscal",
            trecho:
              "prova de regularidade relativa ao Fundo de Garantia por Tempo de Serviço - FGTS",
          }),
        ],
      },
      PAGINAS,
    );

    expect(resultado.exigencias).toEqual([
      expect.objectContaining({ pagina: 2 }),
    ]);
    expect(resultado.recusadas).toEqual([]);
  });

  test("trecho que passa de uma página para a outra: fica com a página onde começa", () => {
    const resultado = exigencias.validarResposta(
      {
        traz_exigencias: true,
        exigencias: [
          exigencia({
            categoria: "proposta",
            descricao: "Enviar amostra em até 5 dias úteis.",
            trecho:
              "A licitante deverá enviar amostra do produto no prazo de 5 dias úteis",
          }),
        ],
      },
      PAGINAS,
    );

    expect(resultado.exigencias[0].pagina).toBe(2);
  });

  test("recusa a exigência cujo trecho não está no edital (inventada)", () => {
    const resultado = exigencias.validarResposta(
      {
        traz_exigencias: true,
        exigencias: [
          exigencia(),
          exigencia({
            categoria: "tecnica",
            descricao: "Registro no CRQ.",
            trecho: "Certidão de registro no Conselho Regional de Química",
          }),
        ],
      },
      PAGINAS,
    );

    expect(resultado.exigencias).toHaveLength(1);
    expect(resultado.recusadas).toEqual([
      expect.stringMatching(/Conselho Regional de Química.*não está no edital/),
    ]);
  });

  test.each([
    [{ categoria: "outra" }, /categoria/],
    [{ descricao: "" }, /descricao/],
    [{ descricao: "x".repeat(201) }, /descricao/],
    [{ trecho: "Da habilitação" }, /curto/],
    [{ trecho: 123 }, /trecho/],
  ])("recusa a exigência com %p", (campos, motivo) => {
    const resultado = exigencias.validarResposta(
      { traz_exigencias: true, exigencias: [exigencia(campos)] },
      PAGINAS,
    );

    expect(resultado.exigencias).toEqual([]);
    expect(resultado.recusadas).toEqual([expect.stringMatching(motivo)]);
  });

  test.each([["documento-que-nao-existe"], [undefined], [42]])(
    "documento fora do catálogo (%p) vira 'outro', sem recusar",
    (documento) => {
      const resultado = exigencias.validarResposta(
        { traz_exigencias: true, exigencias: [exigencia({ documento })] },
        PAGINAS,
      );

      expect(resultado.exigencias[0].documento).toBe("outro");
      expect(resultado.recusadas).toEqual([]);
    },
  );

  test("mais de 40 exigências: fica com as 40 primeiras e avisa", () => {
    const resultado = exigencias.validarResposta(
      {
        traz_exigencias: true,
        exigencias: Array.from({ length: 41 }, () => exigencia()),
      },
      PAGINAS,
    );

    expect(resultado.exigencias).toHaveLength(40);
    expect(resultado.recusadas).toEqual([expect.stringMatching(/40/)]);
  });

  test("documento que não traz exigências", () => {
    expect(
      exigencias.validarResposta(
        { traz_exigencias: false, exigencias: [] },
        PAGINAS,
      ),
    ).toEqual({ traz_exigencias: false, exigencias: [], recusadas: [] });
  });

  test.each([
    [null],
    ["texto"],
    [[]],
    [{ exigencias: [] }],
    [{ traz_exigencias: true }],
    [{ traz_exigencias: true, exigencias: "várias" }],
  ])("resposta fora do formato (%p): null", (dados) => {
    expect(exigencias.validarResposta(dados, PAGINAS)).toBeNull();
  });
});

describe("entradaDoDocumento", () => {
  test("manda cada página com o número dela", () => {
    expect(exigencias.entradaDoDocumento(["um", "dois"])).toEqual({
      paginas: [
        { pagina: 1, texto: "um" },
        { pagina: 2, texto: "dois" },
      ],
    });
  });
});

test("cada categoria tem um nome para mostrar", () => {
  expect(Object.keys(exigencias.CATEGORIAS)).toEqual([
    "juridica",
    "fiscal",
    "tecnica",
    "economica",
    "proposta",
  ]);
});
