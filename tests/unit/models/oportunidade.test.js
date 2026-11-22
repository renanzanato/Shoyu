const database = require("../../../infra/database.js");
const filtro = require("../../../models/filtro.js");
const oportunidade = require("../../../models/oportunidade.js");

// Empresa de saúde em São Paulo que procura luva.
const EMPRESA = {
  ramos: ["saude"],
  palavras_chave: ["luva"],
  uf_sigla: "SP",
  codigo_ibge: "3550308",
};

test("explica quando o catálogo inteiro está sem editais abertos conferidos", async () => {
  jest.spyOn(filtro, "candidatosParaEmpresa").mockResolvedValue([]);
  jest
    .spyOn(database, "query")
    .mockResolvedValue({ rows: [{ existe: false }] });

  try {
    const resultado = await oportunidade.listar(EMPRESA);

    expect(resultado.total).toBe(0);
    expect(resultado.motivoDaListaVazia).toBe(
      "O catálogo está sem editais abertos conferidos no momento. Tente novamente mais tarde.",
    );
  } finally {
    jest.restoreAllMocks();
  }
});

function edital(campos = {}) {
  return {
    ramos: ["saude"],
    objeto_compra: "Aquisição de luvas de procedimento",
    itens: [],
    unidade_uf_sigla: "SP",
    unidade_municipio_nome: "Campinas",
    unidade_codigo_ibge: "3509502",
    ...campos,
  };
}

describe("motivos", () => {
  test("empresa de saúde em SP + edital de luvas em SP: ramo, palavra-chave e localização", () => {
    expect(oportunidade.motivos(EMPRESA, edital())).toEqual([
      {
        tipo: "ramo",
        descricao: "Seu ramo (saúde) combina com o objeto do edital",
      },
      { tipo: "palavra_chave", descricao: "O objeto menciona ‘luva’" },
      { tipo: "localizacao", descricao: "Edital no seu estado (SP)" },
    ]);
  });

  test("mesma empresa + edital de luvas em MG: sem o motivo de localização", () => {
    const tipos = oportunidade
      .motivos(
        EMPRESA,
        edital({ unidade_uf_sigla: "MG", unidade_codigo_ibge: "3106200" }),
      )
      .map(({ tipo }) => tipo);

    expect(tipos).toEqual(["ramo", "palavra_chave"]);
  });

  test("palavra no item: diz o número do item e o que ele pede", () => {
    const motivos = oportunidade.motivos(
      EMPRESA,
      edital({
        objeto_compra: "Material hospitalar",
        itens: [
          { numero_item: 1, descricao: "Gaze" },
          { numero_item: 3, descricao: "Luva de procedimento" },
        ],
      }),
    );

    expect(motivos).toContainEqual({
      tipo: "item",
      descricao: "O item 3 pede ‘Luva de procedimento’",
    });
    expect(motivos.map(({ tipo }) => tipo)).not.toContain("palavra_chave");
  });

  test("a mesma palavra no objeto e num item: um motivo de cada tipo, sem repetir", () => {
    const motivos = oportunidade.motivos(
      EMPRESA,
      edital({
        itens: [
          { numero_item: 1, descricao: "Luva de procedimento P" },
          { numero_item: 2, descricao: "Luva de procedimento M" },
        ],
      }),
    );

    expect(motivos.filter(({ tipo }) => tipo === "palavra_chave")).toHaveLength(
      1,
    );
    expect(motivos.filter(({ tipo }) => tipo === "item")).toEqual([
      { tipo: "item", descricao: "O item 1 pede ‘Luva de procedimento P’" },
    ]);
    expect(new Set(motivos.map((m) => m.descricao)).size).toBe(motivos.length);
  });

  test("descrição longa do item é cortada", () => {
    const longa = `Luva de procedimento ${"x".repeat(200)}`;
    const [motivo] = oportunidade
      .motivos(
        EMPRESA,
        edital({
          objeto_compra: "Material",
          itens: [{ numero_item: 1, descricao: longa }],
        }),
      )
      .filter(({ tipo }) => tipo === "item");

    expect(motivo.descricao.length).toBeLessThan(110);
    expect(motivo.descricao.endsWith("...’")).toBe(true);
  });

  test("mesmo município", () => {
    expect(
      oportunidade.motivos(
        EMPRESA,
        edital({
          unidade_municipio_nome: "São Paulo",
          unidade_codigo_ibge: "3550308",
        }),
      ),
    ).toContainEqual({
      tipo: "localizacao",
      descricao: "Edital na sua cidade (São Paulo/SP)",
    });
  });

  test("um motivo por ramo em comum, com o nome em minúsculas", () => {
    const motivos = oportunidade.motivos(
      { ...EMPRESA, ramos: ["saude", "ti"], palavras_chave: [] },
      edital({ ramos: ["ti", "saude"] }),
    );

    expect(motivos.filter(({ tipo }) => tipo === "ramo")).toEqual([
      {
        tipo: "ramo",
        descricao: "Seu ramo (saúde) combina com o objeto do edital",
      },
      {
        tipo: "ramo",
        descricao:
          "Seu ramo (tecnologia da informação) combina com o objeto do edital",
      },
    ]);
  });

  test("ramo que não está na lista de ramos aparece pelo id", () => {
    expect(
      oportunidade.motivos(
        { ...EMPRESA, ramos: ["zzsaude"], palavras_chave: [] },
        edital({ ramos: ["zzsaude"], unidade_uf_sigla: "RJ" }),
      ),
    ).toEqual([
      {
        tipo: "ramo",
        descricao: "Seu ramo (zzsaude) combina com o objeto do edital",
      },
    ]);
  });

  test("só a localização não é motivo: sem ramo nem palavra, lista vazia", () => {
    expect(
      oportunidade.motivos(
        EMPRESA,
        edital({ ramos: ["obras"], objeto_compra: "Pavimentação" }),
      ),
    ).toEqual([]);
  });

  test("edital ainda não classificado (ramos null) não quebra", () => {
    expect(
      oportunidade
        .motivos(EMPRESA, edital({ ramos: null }))
        .map(({ tipo }) => tipo),
    ).toEqual(["palavra_chave", "localizacao"]);
  });
});

describe("ufsDaBusca", () => {
  test("as UFs de interesse da empresa", () => {
    expect(
      oportunidade.ufsDaBusca({ uf_sigla: "SP", ufs_de_interesse: ["RJ"] }),
    ).toEqual(["RJ"]);
  });

  test("sem UF de interesse, procura no Brasil todo", () => {
    expect(
      oportunidade.ufsDaBusca({ uf_sigla: "SP", ufs_de_interesse: [] }),
    ).toEqual([]);
  });

  test("sem nenhuma das duas, o Brasil todo", () => {
    expect(
      oportunidade.ufsDaBusca({ uf_sigla: null, ufs_de_interesse: [] }),
    ).toEqual([]);
  });

  test("a UF pedida na busca vale no lugar das outras", () => {
    expect(
      oportunidade.ufsDaBusca(
        { uf_sigla: "SP", ufs_de_interesse: ["RJ"] },
        { uf: "MG" },
      ),
    ).toEqual(["MG"]);
  });
});
