const catalogo = require("../../../models/catalogo.js");
const confirmacao = require("../../../models/confirmacao-na-origem.js");
const elegibilidade = require("../../../models/elegibilidade.js");
const filtro = require("../../../models/filtro.js");
const { modulosAlcancados } = require("tests/importados.js");

// Devolve os erros de validação da entrada, ou [] se ela for aceita.
function erros(entrada) {
  try {
    catalogo.validar(entrada);

    return [];
  } catch (erro) {
    if (!(erro instanceof catalogo.ErroDeValidacao)) throw erro;

    return erro.erros;
  }
}

function mensagem(entrada) {
  const [primeiro] = erros(entrada);

  return primeiro?.mensagem;
}

describe("encapsulamento e contrato do catálogo", () => {
  test("nenhum módulo vaza constantes internas de escopo, avisos ou fragmentos SQL", () => {
    const vazamentosProibidos = [
      "CREDENCIAMENTO",
      "PREGAO_ELETRONICO",
      "DOMINIOS_DO_COMPRAS_GOV",
      "MESES_DE_PRAZO_IMPOSSIVEL",
      "SITUACOES_SEM_PROPOSTA",
      "TIPOS_DE_AVISO",
      "PRE_ANALISE",
      "noEscopo",
      "MOTIVOS_DE_EXCLUSAO",
      "VALIDA_NA_ORIGEM",
      "PRAZO_ABERTO_EM_ALGUMA_FONTE",
      "TIPOS_DO_ARQUIVO_PRINCIPAL",
    ];

    for (const modulo of [catalogo, elegibilidade, filtro]) {
      for (const chave of vazamentosProibidos) {
        expect(modulo).not.toHaveProperty(chave);
      }
    }
  });

  test("preserva o contrato de compatibilidade dos módulos auxiliares da coleta", () => {
    expect(filtro.HORAS_DE_GARANTIA).toBe(3);
    expect(catalogo.HORAS_DE_GARANTIA).toBe(3);
    expect(elegibilidade.MODALIDADES_COM_DISPUTA).toEqual(
      catalogo.MODALIDADES_COM_DISPUTA,
    );
    expect(typeof confirmacao.validoAte).toBe("function");
    expect(confirmacao.validoAte).toBe(catalogo.validoAte);
  });

  test("elimina a dependência circular na leitura do detalhe do edital", () => {
    const alcancadosPeloCatalogo = Object.keys(
      modulosAlcancados(["models/catalogo.js"]),
    );
    const alcancadosPeloEdital = Object.keys(
      modulosAlcancados(["models/edital.js"]),
    );

    expect(alcancadosPeloCatalogo).not.toContain("models/edital.js");
    expect(alcancadosPeloEdital).toContain("models/catalogo.js");
    expect(alcancadosPeloEdital).not.toContain("models/filtro.js");
  });
});

test("sem filtro nenhum é válido", () => {
  expect(catalogo.validar({})).toEqual({});
  expect(catalogo.validar()).toEqual({});
});

test("aceita todos os filtros e devolve os valores já convertidos", () => {
  expect(
    catalogo.validar({
      palavra: "  luva nitrílica ",
      uf: "sp",
      codigo_ibge: "3550308",
      valor_min: "1000",
      valor_max: "50000.50",
      incluir_sem_valor: "false",
      prazo_dias: "7",
      modalidade: "6",
      esfera: "m",
      ramo: "saude",
    }),
  ).toEqual({
    palavra: "luva nitrílica",
    uf: "SP",
    codigo_ibge: "3550308",
    valor_min: 1000,
    valor_max: 50000.5,
    incluir_sem_valor: false,
    prazo_dias: 7,
    modalidade: 6,
    esfera: "M",
    ramo: "saude",
  });
});

test("filtro vazio é como filtro não informado", () => {
  expect(catalogo.validar({ uf: "", palavra: "   ", valor_min: "" })).toEqual(
    {},
  );
});

test("filtro desconhecido é recusado", () => {
  expect(erros({ estado: "SP" })).toEqual([
    {
      filtro: "estado",
      mensagem:
        "Filtro desconhecido. Os filtros aceitos são: palavra, uf, codigo_ibge, valor_min, valor_max, incluir_sem_valor, prazo_dias, modalidade, esfera, ramo.",
    },
  ]);
});

test("filtro repetido na URL é recusado", () => {
  expect(mensagem({ uf: ["SP", "RJ"] })).toBe("Informe um valor só.");
});

test("junta todos os erros de uma vez", () => {
  expect(
    erros({ uf: "XX", valor_min: "-1", prazo_dias: "0" }).map(
      (erro) => erro.filtro,
    ),
  ).toEqual(["uf", "valor_min", "prazo_dias"]);
});

test("o erro tem uma mensagem geral", () => {
  expect(() => catalogo.validar({ uf: "XX" })).toThrow("Filtros inválidos.");
});

describe("palavra", () => {
  test("precisa ter pelo menos 2 letras", () => {
    expect(mensagem({ palavra: "a" })).toBe(
      "A palavra-chave precisa ter pelo menos 2 caracteres.",
    );
  });

  test("não pode passar de 100 caracteres", () => {
    expect(mensagem({ palavra: "a".repeat(101) })).toBe(
      "A palavra-chave pode ter no máximo 100 caracteres.",
    );
    expect(erros({ palavra: "a".repeat(100) })).toEqual([]);
  });
});

describe("uf", () => {
  test("UF inexistente é recusada", () => {
    expect(mensagem({ uf: "XX" })).toBe(
      'A UF "XX" não existe. Use a sigla de um estado, como SP ou RJ.',
    );
    expect(mensagem({ uf: "São Paulo" })).toContain("não existe");
  });

  test("aceita as 27 UFs", () => {
    const ufs =
      "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
        " ",
      );

    expect(ufs).toHaveLength(27);

    for (const uf of ufs) {
      expect(catalogo.validar({ uf })).toEqual({ uf });
    }
  });
});

describe("codigo_ibge", () => {
  test("precisa ter 7 dígitos", () => {
    for (const codigo_ibge of ["355030", "35503088", "abc1234", "3550308 x"]) {
      expect(mensagem({ codigo_ibge })).toBe(
        "O código IBGE do município tem 7 dígitos, como 3550308.",
      );
    }
  });
});

describe("valor_min e valor_max", () => {
  test("valor negativo é recusado", () => {
    expect(mensagem({ valor_min: "-1" })).toBe(
      "O valor mínimo não pode ser negativo.",
    );
    expect(mensagem({ valor_max: "-0.01" })).toBe(
      "O valor máximo não pode ser negativo.",
    );
  });

  test("valor que não é número é recusado", () => {
    for (const valor_min of [
      "abc",
      "1.000,00",
      "10,5",
      "R$ 10",
      "1e3",
      "Infinity",
    ]) {
      expect(mensagem({ valor_min })).toBe(
        "O valor mínimo deve ser um número, com ponto nos centavos, como 1500.50.",
      );
    }
  });

  test("zero e centavos são aceitos", () => {
    expect(catalogo.validar({ valor_min: "0", valor_max: "0.99" })).toEqual({
      valor_min: 0,
      valor_max: 0.99,
      incluir_sem_valor: true,
    });
  });

  test("mínimo maior que o máximo é recusado", () => {
    expect(erros({ valor_min: "100", valor_max: "50" })).toEqual([
      {
        filtro: "valor_min",
        mensagem: "O valor mínimo não pode ser maior que o valor máximo.",
      },
    ]);
    expect(erros({ valor_min: "50", valor_max: "50" })).toEqual([]);
  });
});

describe("incluir_sem_valor", () => {
  test("com filtro de valor, o padrão é incluir os editais sem valor informado, e isso fica visível", () => {
    expect(catalogo.validar({ valor_min: "100" })).toEqual({
      valor_min: 100,
      incluir_sem_valor: true,
    });
    expect(catalogo.validar({ valor_max: "100" })).toEqual({
      valor_max: 100,
      incluir_sem_valor: true,
    });
  });

  test("sem filtro de valor, não aparece", () => {
    expect(catalogo.validar({ uf: "SP" })).toEqual({ uf: "SP" });
  });

  test("o usuário pode escolher", () => {
    expect(
      catalogo.validar({ valor_min: "100", incluir_sem_valor: "false" }),
    ).toMatchObject({ incluir_sem_valor: false });
    expect(
      catalogo.validar({ valor_min: "100", incluir_sem_valor: "true" }),
    ).toMatchObject({ incluir_sem_valor: true });
    expect(catalogo.validar({ incluir_sem_valor: "false" })).toEqual({
      incluir_sem_valor: false,
    });
  });

  test("só aceita true ou false", () => {
    expect(mensagem({ incluir_sem_valor: "talvez" })).toBe(
      "Use true para incluir ou false para esconder os editais sem valor informado.",
    );
  });
});

describe("prazo_dias", () => {
  test("prazo inválido é recusado", () => {
    for (const prazo_dias of ["0", "-3", "1.5", "abc", "366", "7 dias"]) {
      expect(mensagem({ prazo_dias })).toBe(
        "O prazo deve ser um número inteiro de dias, de 1 a 365.",
      );
    }
  });

  test("aceita de 1 a 365", () => {
    expect(catalogo.validar({ prazo_dias: "1" })).toEqual({ prazo_dias: 1 });
    expect(catalogo.validar({ prazo_dias: "365" })).toEqual({
      prazo_dias: 365,
    });
  });
});

describe("modalidade", () => {
  test("precisa ser o código numérico do PNCP", () => {
    for (const modalidade of ["pregão", "0", "-6", "6.5"]) {
      expect(mensagem({ modalidade })).toBe(
        "A modalidade deve ser o código numérico do PNCP, como 6 (Pregão - Eletrônico) ou 8 (Dispensa).",
      );
    }
  });
});

describe("esfera", () => {
  test("esfera inexistente é recusada", () => {
    expect(mensagem({ esfera: "X" })).toBe(
      'A esfera "X" não existe. Use F (federal), E (estadual), M (municipal) ou N (não se aplica).',
    );
  });

  test("aceita F, E, M e N", () => {
    for (const esfera of ["F", "E", "M", "N"]) {
      expect(catalogo.validar({ esfera })).toEqual({ esfera });
    }
  });
});

describe("ramo", () => {
  test("ramo inexistente é recusado, com a lista dos que existem", () => {
    expect(mensagem({ ramo: "astronomia" })).toBe(
      'O ramo "astronomia" não existe. Os ramos são: saude, epi, ti, limpeza, alimentacao, obras, veiculos, escritorio, servicos_gerais, nao_classificado.',
    );
  });

  test("aceita os ramos da lista e o não classificado", () => {
    expect(catalogo.validar({ ramo: "ti" })).toEqual({ ramo: "ti" });
    expect(catalogo.validar({ ramo: "nao_classificado" })).toEqual({
      ramo: "nao_classificado",
    });
  });
});

describe("consultaDosItens", () => {
  // Para escolher os itens que mostrar, basta o item ter uma das palavras: o
  // edital já foi encontrado pela busca completa.
  test("junta as palavras com “ou”", () => {
    expect(catalogo.consultaDosItens("luva nitrílica")).toBe(
      "luva or nitrílica",
    );
  });

  test("mantém o trecho entre aspas inteiro", () => {
    expect(catalogo.consultaDosItens('"luva nitrílica" caixa')).toBe(
      '"luva nitrílica" or caixa',
    );
  });

  test("deixa de fora as palavras excluídas com - e o “or” digitado", () => {
    expect(catalogo.consultaDosItens("luva -cirurgica or seringa")).toBe(
      "luva or seringa",
    );
  });

  test("sem palavra que sirva, devolve null", () => {
    expect(catalogo.consultaDosItens(undefined)).toBeNull();
    expect(catalogo.consultaDosItens("-cirurgica")).toBeNull();
  });
});
