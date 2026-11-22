const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const oportunidade = require("../../../../models/oportunidade.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-oportunidade-";

// Ramos e palavras que só existem nos editais deste teste: assim os editais
// de verdade do banco de desenvolvimento nunca aparecem aqui.
const SAUDE = "zzopsaude";
const OBRAS = "zzopobras";
const LUVA = "zzopluva";

const SAO_PAULO = "3550308";
const CAMPINAS = "3509502";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Notas para a empresa de saúde de São Paulo, sem palavra-chave:
// ramo 40 + localização (município 20, UF 15) + prazo (5 dias ou mais 10,
// menos 5).
const EDITAIS = [
  // 40 + 15 + 5 = 60
  {
    nome: "saude-sp-2d",
    objeto: "MATERIAL HOSPITALAR",
    prazo: 2,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [SAUDE],
  },
  // 40 + 15 + 10 = 65
  {
    nome: "saude-sp-20d",
    objeto: "MEDICAMENTOS",
    prazo: 20,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [SAUDE],
  },
  // 40 + 20 + 10 = 70
  {
    nome: "saude-capital-30d",
    objeto: "MEDICAMENTOS",
    prazo: 30,
    uf: "SP",
    ibge: SAO_PAULO,
    ramos: [SAUDE],
  },
  {
    nome: "saude-rj-3d",
    objeto: "MATERIAL HOSPITALAR",
    prazo: 3,
    uf: "RJ",
    ibge: "3304557",
    ramos: [SAUDE],
  },
  {
    nome: "saude-sp-encerrado",
    objeto: "MEDICAMENTOS",
    prazo: -1,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [SAUDE],
  },
  // 40 + 15 + 5 = 60, empata com saude-sp-2d e fica depois pelo prazo
  {
    nome: "luva-sp-4d",
    objeto: `LUVAS DE PROCEDIMENTO ${LUVA}`,
    prazo: 4,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [SAUDE],
  },
  {
    nome: "luva-mg-6d",
    objeto: `LUVAS DE PROCEDIMENTO ${LUVA}`,
    prazo: 6,
    uf: "MG",
    ibge: "3106200",
    ramos: [SAUDE],
  },
  {
    nome: "luva-obra-sp-5d",
    objeto: `LUVA ${LUVA} PARA ESGOTO`,
    prazo: 5,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [OBRAS],
  },
  {
    nome: "item-sp-8d",
    objeto: "MATERIAL DE CONSUMO",
    prazo: 8,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [OBRAS],
  },
  {
    nome: "obras-sp-1d",
    objeto: "PAVIMENTAÇÃO",
    prazo: 1,
    uf: "SP",
    ibge: CAMPINAS,
    ramos: [OBRAS],
  },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    await edital.salvar({
      numeroControlePNCP: PREFIXO + dados.nome,
      objetoCompra: dados.objeto,
      dataEncerramentoProposta: daquiADias(dados.prazo),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: {
        ufSigla: dados.uf,
        municipioNome: "Município de teste",
        codigoIbge: dados.ibge,
      },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + dados.nome, dados.ramos],
    });
  }

  await item.substituirDoEdital(PREFIXO + "item-sp-8d", [
    { numeroItem: 1, descricao: "Papel A4" },
    { numeroItem: 2, descricao: `Luva de raspa ${LUVA}` },
  ]);
  await edital.atualizarBusca(PREFIXO + "item-sp-8d");
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

// Uma linha da tabela empresas, só com o que a busca usa.
function empresa({
  uf = "SP",
  ibge = SAO_PAULO,
  ramos = [],
  ufs = [],
  palavras = [],
} = {}) {
  return {
    uf_sigla: uf,
    codigo_ibge: ibge,
    ramos,
    ufs_de_interesse: ufs,
    palavras_chave: palavras,
  };
}

function nomes(resultado) {
  return resultado.editais.map((encontrado) =>
    encontrado.numero_controle_pncp.replace(PREFIXO, ""),
  );
}

function porNome(resultado) {
  return Object.fromEntries(
    resultado.editais.map((encontrado) => [
      encontrado.numero_controle_pncp.replace(PREFIXO, ""),
      encontrado,
    ]),
  );
}

describe("o que aparece e em que ordem", () => {
  test("empresa de saúde em SP: recomenda no Brasil todo e prioriza os próximos", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }));

    expect(nomes(resultado)).toEqual([
      "saude-capital-30d",
      "saude-sp-20d",
      "saude-sp-2d",
      "luva-sp-4d",
      "luva-mg-6d",
      "saude-rj-3d",
    ]);
    expect(resultado.editais.map(({ nota }) => nota)).toEqual([
      70, 65, 60, 60, 50, 45,
    ]);
    expect(resultado.total).toBe(6);
  });

  test("cada edital traz a nota e o detalhamento", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }));

    expect(resultado.editais[0]).toMatchObject({
      nota: 70,
      detalhamento: { ramo: 40, palavras: 0, localizacao: 20, prazo: 10 },
    });
  });

  test("não aparece edital encerrado ou de outro ramo", async () => {
    const encontrados = nomes(
      await oportunidade.listar(empresa({ ramos: [SAUDE] })),
    );

    expect(encontrados).not.toContain("saude-sp-encerrado");
    expect(encontrados).toContain("saude-rj-3d");
    expect(encontrados).not.toContain("obras-sp-1d");
  });

  test("sem UF de interesse, a sede melhora a nota sem filtrar outros estados", async () => {
    const resultado = await oportunidade.listar(
      empresa({ uf: "RJ", ibge: "3304557", ramos: [SAUDE] }),
    );

    expect(nomes(resultado)).toContain("saude-rj-3d");
    expect(nomes(resultado)).toContain("saude-sp-20d");
    expect(resultado.ufs).toEqual([]);
    expect(porNome(resultado)["saude-rj-3d"].nota).toBeGreaterThan(
      porNome(resultado)["saude-sp-2d"].nota,
    );
  });

  test("palavra-chave traz edital de outro ramo, inclusive pelo item", async () => {
    const resultado = await oportunidade.listar(empresa({ palavras: [LUVA] }));

    expect(nomes(resultado).sort()).toEqual(
      ["item-sp-8d", "luva-mg-6d", "luva-obra-sp-5d", "luva-sp-4d"].sort(),
    );
  });
});

describe("motivos", () => {
  test("empresa de saúde em SP + edital de luvas em SP: ramo, palavra-chave e localização", async () => {
    const resultado = await oportunidade.listar(
      empresa({ ramos: [SAUDE], palavras: [LUVA] }),
    );

    expect(porNome(resultado)["luva-sp-4d"].motivos).toEqual([
      {
        tipo: "ramo",
        descricao: `Seu ramo (${SAUDE}) combina com o objeto do edital`,
      },
      { tipo: "palavra_chave", descricao: `O objeto menciona ‘${LUVA}’` },
      { tipo: "localizacao", descricao: "Edital no seu estado (SP)" },
    ]);
  });

  test("mesma empresa + edital de luvas em MG: sem o motivo de localização", async () => {
    const resultado = await oportunidade.listar(
      empresa({ ramos: [SAUDE], palavras: [LUVA], ufs: ["SP", "MG"] }),
    );

    expect(
      porNome(resultado)["luva-mg-6d"].motivos.map(({ tipo }) => tipo),
    ).toEqual(["ramo", "palavra_chave"]);
  });

  test("palavra só no item: motivo do item", async () => {
    const resultado = await oportunidade.listar(empresa({ palavras: [LUVA] }));

    expect(porNome(resultado)["item-sp-8d"].motivos).toEqual([
      { tipo: "item", descricao: `O item 2 pede ‘Luva de raspa ${LUVA}’` },
      { tipo: "localizacao", descricao: "Edital no seu estado (SP)" },
    ]);
  });

  test("todo edital da lista tem pelo menos um motivo além da localização", async () => {
    const resultado = await oportunidade.listar(
      empresa({ ramos: [SAUDE, OBRAS], palavras: [LUVA], ufs: ["SP", "MG"] }),
    );

    expect(resultado.editais.length).toBeGreaterThan(0);

    for (const encontrado of resultado.editais) {
      expect(
        encontrado.motivos.some(({ tipo }) => tipo !== "localizacao"),
      ).toBe(true);
    }
  });
});

describe("empresa sem ramo e sem palavra-chave", () => {
  test("lista vazia com o motivo, sem chutar", async () => {
    const resultado = await oportunidade.listar(empresa());

    expect(resultado.total).toBe(0);
    expect(resultado.editais).toEqual([]);
    expect(resultado.motivoDaListaVazia).toBe(
      "A empresa não tem ramo nem palavra-chave. Diga o que ela vende para a Shoyu procurar editais.",
    );
  });

  test("quem tem ramo não recebe esse motivo", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }));

    expect(resultado.motivoDaListaVazia).toBeNull();
  });
});

describe("filtros da busca", () => {
  test("prazo_dias deixa só os que fecham nos próximos dias", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }), {
      filtros: { prazo_dias: 15 },
    });

    expect(nomes(resultado)).toEqual([
      "saude-sp-2d",
      "luva-sp-4d",
      "luva-mg-6d",
      "saude-rj-3d",
    ]);
  });

  test("uf troca as UFs da empresa", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }), {
      filtros: { uf: "RJ" },
    });

    expect(nomes(resultado)).toEqual(["saude-rj-3d"]);
    expect(resultado.ufs).toEqual(["RJ"]);
  });

  test("paginação segue a ordem da nota", async () => {
    const resultado = await oportunidade.listar(empresa({ ramos: [SAUDE] }), {
      pagina: 2,
      porPagina: 3,
    });

    expect(nomes(resultado)).toEqual([
      "luva-sp-4d",
      "luva-mg-6d",
      "saude-rj-3d",
    ]);
    expect(resultado.total).toBe(6);
  });
});

describe("resumo da IA", () => {
  test("cada edital traz o resumo guardado, ou null", async () => {
    const guardado = {
      o_que_compra: "Medicamentos para a rede municipal.",
      quantidade_principal: null,
      valor: null,
      prazo: null,
      onde: "Município de teste/SP",
    };

    await database.query({
      text: "UPDATE editais SET resumo = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + "saude-sp-20d", JSON.stringify(guardado)],
    });

    const editais = porNome(
      await oportunidade.listar(empresa({ ramos: [SAUDE] })),
    );

    expect(editais["saude-sp-20d"].resumo).toEqual(guardado);
    expect(editais["saude-sp-2d"].resumo).toBeNull();
  });
});
