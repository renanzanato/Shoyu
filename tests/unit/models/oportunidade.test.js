const catalogo = require("../../../models/catalogo.js");
const oportunidade = require("../../../models/oportunidade.js");

// Empresa de saúde em São Paulo que procura luva.
const EMPRESA = {
  ramos: ["saude"],
  palavras_chave: ["luva"],
  uf_sigla: "SP",
  codigo_ibge: "3550308",
};

test("explica quando o catálogo inteiro está sem editais abertos conferidos", async () => {
  jest
    .spyOn(catalogo, "candidatosParaEmpresa")
    .mockResolvedValue({ candidatos: [], catalogoDisponivel: false });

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

async function motivos(empresa, editalDados) {
  jest.spyOn(catalogo, "candidatosParaEmpresa").mockResolvedValue({
    candidatos: [
      {
        id: "edital-1",
        numero_controle_pncp: "n",
        elegibilidade: null,
        ...editalDados,
      },
    ],
    catalogoDisponivel: true,
  });
  jest
    .spyOn(catalogo, "hidratarPagina")
    .mockImplementation(async (pagina) => pagina);

  try {
    const resultado = await oportunidade.listar(empresa);

    return resultado.editais[0]?.motivos ?? [];
  } finally {
    jest.restoreAllMocks();
  }
}

describe("motivos", () => {
  test("empresa de saúde em SP + edital de luvas em SP: ramo, palavra-chave e localização", async () => {
    expect(await motivos(EMPRESA, edital())).toEqual([
      {
        tipo: "ramo",
        descricao: "Seu ramo (saúde) combina com o objeto do edital",
      },
      { tipo: "palavra_chave", descricao: "O objeto menciona ‘luva’" },
      { tipo: "localizacao", descricao: "Edital no seu estado (SP)" },
    ]);
  });

  test("mesma empresa + edital de luvas em MG: sem o motivo de localização", async () => {
    const tipos = (
      await motivos(
        EMPRESA,
        edital({ unidade_uf_sigla: "MG", unidade_codigo_ibge: "3106200" }),
      )
    ).map(({ tipo }) => tipo);

    expect(tipos).toEqual(["ramo", "palavra_chave"]);
  });

  test("palavra no item: diz o número do item e o que ele pede", async () => {
    const motivosDoEdital = await motivos(
      EMPRESA,
      edital({
        objeto_compra: "Material hospitalar",
        itens: [
          { numero_item: 1, descricao: "Gaze" },
          { numero_item: 3, descricao: "Luva de procedimento" },
        ],
      }),
    );

    expect(motivosDoEdital).toContainEqual({
      tipo: "item",
      descricao: "O item 3 pede ‘Luva de procedimento’",
    });
    expect(motivosDoEdital.map(({ tipo }) => tipo)).not.toContain(
      "palavra_chave",
    );
  });

  test("a mesma palavra no objeto e num item: um motivo de cada tipo, sem repetir", async () => {
    const motivosDoEdital = await motivos(
      EMPRESA,
      edital({
        itens: [
          { numero_item: 1, descricao: "Luva de procedimento P" },
          { numero_item: 2, descricao: "Luva de procedimento M" },
        ],
      }),
    );

    expect(
      motivosDoEdital.filter(({ tipo }) => tipo === "palavra_chave"),
    ).toHaveLength(1);
    expect(motivosDoEdital.filter(({ tipo }) => tipo === "item")).toEqual([
      { tipo: "item", descricao: "O item 1 pede ‘Luva de procedimento P’" },
    ]);
    expect(new Set(motivosDoEdital.map((m) => m.descricao)).size).toBe(
      motivosDoEdital.length,
    );
  });

  test("descrição longa do item é cortada", async () => {
    const longa = `Luva de procedimento ${"x".repeat(200)}`;
    const [motivo] = (
      await motivos(
        EMPRESA,
        edital({
          objeto_compra: "Material",
          itens: [{ numero_item: 1, descricao: longa }],
        }),
      )
    ).filter(({ tipo }) => tipo === "item");

    expect(motivo.descricao.length).toBeLessThan(110);
    expect(motivo.descricao.endsWith("...’")).toBe(true);
  });

  test("mesmo município", async () => {
    expect(
      await motivos(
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

  test("um motivo por ramo em comum, com o nome em minúsculas", async () => {
    const motivosDoEdital = await motivos(
      { ...EMPRESA, ramos: ["saude", "ti"], palavras_chave: [] },
      edital({ ramos: ["ti", "saude"] }),
    );

    expect(motivosDoEdital.filter(({ tipo }) => tipo === "ramo")).toEqual([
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

  test("ramo que não está na lista de ramos aparece pelo id", async () => {
    expect(
      await motivos(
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

  test("só a localização não é motivo: sem ramo nem palavra, lista vazia", async () => {
    expect(
      await motivos(
        EMPRESA,
        edital({ ramos: ["obras"], objeto_compra: "Pavimentação" }),
      ),
    ).toEqual([]);
  });

  test("edital ainda não classificado (ramos null) não quebra", async () => {
    expect(
      (await motivos(EMPRESA, edital({ ramos: null }))).map(({ tipo }) => tipo),
    ).toEqual(["palavra_chave", "localizacao"]);
  });
});

describe("ufs da lista", () => {
  test("as UFs de interesse da empresa", async () => {
    expect(
      (await oportunidade.listar({ uf_sigla: "SP", ufs_de_interesse: ["RJ"] }))
        .ufs,
    ).toEqual(["RJ"]);
  });

  test("sem UF de interesse, procura no Brasil todo", async () => {
    expect(
      (await oportunidade.listar({ uf_sigla: "SP", ufs_de_interesse: [] })).ufs,
    ).toEqual([]);
  });

  test("sem nenhuma das duas, o Brasil todo", async () => {
    expect(
      (await oportunidade.listar({ uf_sigla: null, ufs_de_interesse: [] })).ufs,
    ).toEqual([]);
  });

  test("a UF pedida na busca vale no lugar das outras", async () => {
    expect(
      (
        await oportunidade.listar(
          { uf_sigla: "SP", ufs_de_interesse: ["RJ"] },
          { filtros: { uf: "MG" } },
        )
      ).ufs,
    ).toEqual(["MG"]);
  });
});
