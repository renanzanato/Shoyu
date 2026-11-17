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
  test("começa com os 8 ramos combinados", () => {
    expect(ramo.listar().map((item) => item.id)).toEqual([
      "saude",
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
