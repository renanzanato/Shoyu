const ramo = require("../../../models/ramo.js");

// Editais reais do PNCP, com os itens (ver docs/pncp-itens-e-arquivos.md).
function editalReal(numero) {
  const edital = require(`../../fixtures/pncp/edital-${numero}.json`);
  const itens = require(`../../fixtures/pncp/itens-${numero}.json`);

  return {
    objeto: edital.objetoCompra,
    itens: itens.map((item) => item.descricao),
  };
}

const materialHospitalar = editalReal("46374500000194-2026-9448");
const alimentos = editalReal("13937149000143-2024-2078");
const banheirosQuimicos = editalReal("46634044000174-2024-166");

describe("lista de ramos", () => {
  test("tem os 9 ramos combinados", () => {
    expect(ramo.listar().map((item) => item.id)).toEqual([
      "saude",
      "epi",
      "ti",
      "limpeza",
      "alimentacao",
      "obras",
      "veiculos",
      "escritorio",
      "servicos_gerais",
    ]);
  });

  test("todo ramo tem nome e palavras-chave", () => {
    for (const item of ramo.listar()) {
      expect(item.nome).toEqual(expect.any(String));
      expect(item.palavras.length).toBeGreaterThan(0);
    }
  });

  test("palavra-chave é um texto ou { palavra, exceto } com as exceções", () => {
    for (const item of ramo.listar()) {
      for (const chave of item.palavras) {
        if (typeof chave === "string") continue;

        expect(chave).toEqual({
          palavra: expect.any(String),
          exceto: expect.any(Array),
        });
        expect(chave.exceto.length).toBeGreaterThan(0);
      }
    }
  });

  test("existe() reconhece os ramos da lista e o “não classificado”", () => {
    expect(ramo.existe("saude")).toBe(true);
    expect(ramo.existe("nao_classificado")).toBe(true);
    expect(ramo.existe("astronomia")).toBe(false);
  });

  test("nome() devolve o nome para mostrar", () => {
    expect(ramo.nome("ti")).toBe("Tecnologia da informação");
    expect(ramo.nome("nao_classificado")).toBe("Não classificado");
  });
});

describe("classificar editais reais", () => {
  test("material hospitalar: saúde", () => {
    expect(materialHospitalar.objeto).toBe(
      "AQUISIÇÃO BOLSA COLETORA DE EXCRETA 0 À 1000 ML SISTEMA FECHADO",
    );
    expect(ramo.classificar(materialHospitalar)).toEqual(["saude"]);
  });

  test("“Aquisição de bens comuns” com itens de comida: alimentação, pelos itens", () => {
    expect(alimentos.objeto).toBe("Aquisição de bens comuns");
    expect(ramo.classificar(alimentos)).toEqual(["alimentacao"]);
  });

  test("o mesmo edital sem os itens fica não classificado, sem chute", () => {
    expect(ramo.classificar({ objeto: alimentos.objeto, itens: [] })).toEqual([
      "nao_classificado",
    ]);
  });

  test("locação de banheiros químicos: serviços gerais", () => {
    expect(ramo.classificar(banheirosQuimicos)).toEqual(["servicos_gerais"]);
  });

  test("palavra perdida no detalhamento do item não decide o ramo", () => {
    // Os itens dos banheiros citam "caixa de limpeza" e "papel higiênico" no
    // meio da especificação: isso não faz do edital um edital de limpeza.
    expect(banheirosQuimicos.itens.join(" ")).toContain("limpeza");
    expect(ramo.classificar(banheirosQuimicos)).not.toContain("limpeza");
  });
});

describe("regras da classificação", () => {
  function classificarObjeto(objeto) {
    return ramo.classificar({ objeto, itens: [] });
  }

  test("um edital pode ter mais de um ramo, na ordem da lista", () => {
    expect(
      classificarObjeto(
        "Aquisição de material de limpeza e de computadores para a secretaria",
      ),
    ).toEqual(["ti", "limpeza"]);
  });

  test("ignora acento, maiúscula e plural", () => {
    expect(classificarObjeto("AQUISIÇÃO DE VEÍCULOS")).toEqual(["veiculos"]);
    expect(classificarObjeto("aquisicao de veiculo")).toEqual(["veiculos"]);
    expect(classificarObjeto("Materiais HOSPITALARES")).toEqual(["saude"]);
  });

  test("ignora quebras de linha e espaços repetidos", () => {
    expect(classificarObjeto("Aquisição de material\r\nde   limpeza")).toEqual([
      "limpeza",
    ]);
  });

  test("só vale a palavra inteira", () => {
    // "carneiro" não é "carne".
    expect(classificarObjeto("Aquisição de carneiros reprodutores")).toEqual([
      "nao_classificado",
    ]);
  });

  test("“mão de obra” não é obra", () => {
    expect(classificarObjeto("Fornecimento de mão de obra temporária")).toEqual(
      ["servicos_gerais"],
    );
    expect(classificarObjeto("Execução de obras de pavimentação")).toEqual([
      "obras",
    ]);
  });

  test("objeto vago: não classificado", () => {
    expect(classificarObjeto("Aquisição de bens comuns")).toEqual([
      "nao_classificado",
    ]);
    expect(classificarObjeto("")).toEqual(["nao_classificado"]);
    expect(ramo.classificar({ objeto: null, itens: [] })).toEqual([
      "nao_classificado",
    ]);
  });

  test("um exemplo de cada ramo", () => {
    expect(classificarObjeto("Aquisição de medicamentos")).toEqual(["saude"]);
    expect(classificarObjeto("Licença de software de gestão")).toEqual(["ti"]);
    expect(classificarObjeto("Serviço de dedetização")).toEqual(["limpeza"]);
    expect(classificarObjeto("Gêneros alimentícios para merenda")).toEqual([
      "alimentacao",
    ]);
    expect(classificarObjeto("Reforma da escola municipal")).toEqual(["obras"]);
    expect(classificarObjeto("Aquisição de pneus")).toEqual(["veiculos"]);
    expect(classificarObjeto("Material de expediente")).toEqual(["escritorio"]);
    expect(classificarObjeto("Serviço de vigilância patrimonial")).toEqual([
      "servicos_gerais",
    ]);
  });
});

describe("EPI e a luva que é conexão de cano", () => {
  function classificarObjeto(objeto) {
    return ramo.classificar({ objeto, itens: [] });
  }

  // Itens reais do PNCP, de editais de obra: "luva" aqui é conexão
  // hidráulica ou elétrica, não luva de mão.
  const LUVAS_DE_CANO = [
    "LUVA SIMPLES, PVC, SERIE NORMAL, ESGOTO PREDIAL, DN 50 MM, LINHA",
    'LUVA, EM FERRO GALVANIZADO, DN 65 (2 1/2"), CONEXÃO ROSQUEADA',
    "luva 100 mm de pvc ,esgoto: fornecimento e instalação",
    'FORNECIMENTO E INSTALAÇÃO DE LUVA GALVANIZADO 1-1/2"',
  ];

  test("luva de mão é saúde e EPI", () => {
    expect(classificarObjeto("Aquisição de luvas de procedimento")).toEqual([
      "saude",
      "epi",
    ]);
    expect(
      ramo.classificar({
        objeto: "Aquisição de bens comuns",
        itens: ["LUVAS PROCEDIMENOS TAM M"],
      }),
    ).toEqual(["saude", "epi"]);
  });

  test("outros equipamentos de proteção são EPI", () => {
    expect(
      classificarObjeto("Aquisição de equipamentos de proteção individual"),
    ).toEqual(["epi"]);
    expect(classificarObjeto("Aquisição de máscaras e aventais")).toEqual([
      "epi",
    ]);
    expect(classificarObjeto("Aquisição de botinas e capacetes")).toEqual([
      "epi",
    ]);
  });

  test("luva de cano não é saúde nem EPI", () => {
    for (const descricao of LUVAS_DE_CANO) {
      expect(
        ramo.classificar({
          objeto: "Execução de obra de ampliação da escola",
          itens: [descricao],
        }),
      ).toEqual(["obras"]);
    }
  });

  test("a exceção só vale no trecho em que aparece", () => {
    // O PVC do primeiro item não apaga a luva de mão do segundo.
    expect(
      ramo.classificar({
        objeto: "Execução de obra de ampliação da escola",
        itens: [
          LUVAS_DE_CANO[0],
          "LUVA NITRÍLICA PARA PROCEDIMENTO, TAMANHO M",
        ],
      }),
    ).toEqual(["saude", "epi", "obras"]);
  });

  test("a exceção também é palavra inteira", () => {
    // "tubo" é exceção, mas "tubular" não é "tubo".
    expect(classificarObjeto("Luva de malha tubular")).toEqual([
      "saude",
      "epi",
    ]);
  });
});

describe("item que contradiz o ramo", () => {
  test("luva de cano contradiz EPI e saúde", () => {
    for (const id of ["epi", "saude"]) {
      expect(
        ramo.contradizRamo(id, "luva 100 mm de pvc ,esgoto: fornecimento"),
      ).toBe(true);
      expect(
        ramo.contradizRamo(id, "LUVA DE CORRER PARA TUBO ROSCAVEL, PVC, 1 1/2"),
      ).toBe(true);
    }
  });

  test("luva de mão e outros itens do ramo não contradizem", () => {
    expect(
      ramo.contradizRamo("epi", "LUVA NITRÍLICA PARA PROCEDIMENTO, TAMANHO M"),
    ).toBe(false);
    expect(ramo.contradizRamo("epi", "MÁSCARA PFF2")).toBe(false);
  });

  test("item sem palavra-chave do ramo não contradiz: só não confirma", () => {
    expect(ramo.contradizRamo("epi", "ÁLCOOL EM GEL 70%")).toBe(false);
  });

  test("ramo sem exceções nunca é contradito", () => {
    expect(ramo.contradizRamo("obras", "luva 100 mm de pvc ,esgoto")).toBe(
      false,
    );
    expect(ramo.contradizRamo("nao_classificado", "luva de pvc")).toBe(false);
  });

  test("a exceção perdida no detalhamento não conta", () => {
    // Só o nome do item decide, como na classificação.
    expect(
      ramo.contradizRamo(
        "epi",
        "LUVA DE LÁTEX TAMANHO G: embalagem em saco de pvc com 100 unidades",
      ),
    ).toBe(false);
  });
});
