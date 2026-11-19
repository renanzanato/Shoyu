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

describe("semPlanilhas", () => {
  // Página de planilha de preços como sai do PDF: só números, com milhares
  // de caracteres.
  const PLANILHA = "12 0,666666667 11 0,727272727 28 0,285714286 ".repeat(100);

  test("troca o texto da página que é só números por um aviso curto, sem mudar a numeração", () => {
    const paginas = exigencias.semPlanilhas([PAGINAS[0], PLANILHA, PAGINAS[1]]);

    expect(paginas).toHaveLength(3);
    expect(paginas[0]).toBe(PAGINAS[0]);
    expect(paginas[1]).toMatch(/planilha/i);
    expect(paginas[1].length).toBeLessThan(100);
    expect(paginas[2]).toBe(PAGINAS[1]);
  });

  test("mantém a página curta com números (capa, sumário) e a de texto longa", () => {
    const texto = PAGINAS[0].repeat(20);

    expect(exigencias.semPlanilhas(["Nº 12/2026 - 15/03/2026", texto])).toEqual(
      ["Nº 12/2026 - 15/03/2026", texto],
    );
  });
  test("limite: página só de números com 1.999 caracteres fica; com 2.000 sai", () => {
    const numeros = (tamanho) => "1 2,5 ".repeat(400).slice(0, tamanho);

    expect(exigencias.semPlanilhas([numeros(1999)])).toEqual([numeros(1999)]);
    expect(exigencias.semPlanilhas([numeros(2000)])[0]).toMatch(/planilha/i);
  });

  test("letras com acento contam como letra", () => {
    const texto = "ÇÃÉÍÓÚ ÂÊÔ 1,23 ".repeat(200);

    expect(exigencias.semPlanilhas([texto])).toEqual([texto]);
  });

  test("relação de itens (descrição, unidade e preço) fica: não é só número", () => {
    const itens =
      "1 Luva de procedimento tamanho M caixa 100 un 50 R$ 25,90\n".repeat(60);

    expect(exigencias.semPlanilhas([itens])).toEqual([itens]);
  });

  test("quadro de habilitação com prazos e números fica", () => {
    const quadro =
      "8.1.1 Certidão negativa de débitos federais, válida por 180 dias, emitida em 01/02/2026.\n".repeat(
        30,
      );

    expect(exigencias.semPlanilhas([quadro])).toEqual([quadro]);
  });

  test("sumário só de pontinhos e números de página sai", () => {
    const sumario = `1. INTRODUÇÃO${".".repeat(150)}5\n`.repeat(20);

    expect(exigencias.semPlanilhas([sumario])[0]).toMatch(/planilha/i);
  });

  test("página vazia (escaneada) e documento sem páginas", () => {
    expect(exigencias.semPlanilhas(["", "texto"])).toEqual(["", "texto"]);
    expect(exigencias.semPlanilhas([])).toEqual([]);
  });

  test("não mexe na lista recebida", () => {
    const paginas = [PAGINAS[0], PLANILHA];

    exigencias.semPlanilhas(paginas);

    expect(paginas).toEqual([PAGINAS[0], PLANILHA]);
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
