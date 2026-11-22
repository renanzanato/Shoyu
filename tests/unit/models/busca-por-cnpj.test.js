const busca = require("../../../models/busca-por-cnpj.js");

// Simula o fetch do navegador: `respostas` diz o que cada rota responde,
// como [status, corpo]. Uma rota com Error faz a rede falhar.
function simularApi({ empresas, oportunidades }) {
  const chamadas = [];

  async function fetch(url, opcoes = {}) {
    chamadas.push({ url, metodo: opcoes.method ?? "GET", corpo: opcoes.body });

    const resposta = url.startsWith("/api/v1/empresas/")
      ? oportunidades
      : empresas;

    if (resposta instanceof Error) throw resposta;

    const [status, corpo] = resposta;

    return { ok: status < 400, status, json: async () => corpo };
  }

  return { fetch, chamadas };
}

const EMPRESA = {
  cnpj: "12345678000195",
  razao_social: "EMPRESA LTDA",
  nome_fantasia: "EMPRESA",
  municipio_nome: "SAO PAULO",
  uf_sigla: "SP",
  ramos: [{ id: "saude", nome: "Saúde" }],
};

const EDITAL = { id: "1", objeto_compra: "LUVAS", motivos: [] };

const OPORTUNIDADES = {
  total: 1,
  pagina: 1,
  por_pagina: 20,
  total_paginas: 1,
  motivo_da_lista_vazia: null,
  editais: [EDITAL],
};

test("cadastra pela rota de empresas e depois lista as oportunidades", async () => {
  const api = simularApi({
    empresas: [201, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, OPORTUNIDADES],
  });

  const resultado = await busca.buscarOportunidades("12.345.678/0001-95", {
    fetch: api.fetch,
  });

  expect(api.chamadas).toEqual([
    {
      url: "/api/v1/empresas",
      metodo: "POST",
      corpo: JSON.stringify({ cnpj: "12.345.678/0001-95" }),
    },
    {
      url: "/api/v1/empresas/12345678000195/oportunidades?por_pagina=20&pagina=1",
      metodo: "GET",
      corpo: undefined,
    },
  ]);
  expect(resultado).toEqual({
    estado: "encontrou",
    empresa: EMPRESA,
    aviso: null,
    total: 1,
    pagina: 1,
    totalPaginas: 1,
    editais: [EDITAL],
    foraDasNovas: [],
    certidoes: {},
    consultarCertidoes: false,
  });
});

test.each([
  ["com editais", OPORTUNIDADES],
  [
    "sem nenhum aberto para nova proposta",
    { ...OPORTUNIDADES, total: 0, editais: [] },
  ],
])("%s: traz os que ficaram fora das novas oportunidades", async (_, corpo) => {
  const FORA = [
    {
      id: "e2",
      objeto_compra: "MEDICAMENTOS",
      nota: 80,
      elegibilidade: { status: "restrito_a_convocados" },
    },
  ];
  const api = simularApi({
    empresas: [201, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, { ...corpo, fora_das_novas: FORA }],
  });

  const resultado = await busca.buscarOportunidades(EMPRESA.cnpj, api);

  expect(resultado.foraDasNovas).toEqual(FORA);
});

test.each([
  ["com editais", OPORTUNIDADES],
  ["sem editais", { ...OPORTUNIDADES, total: 0, editais: [] }],
])(
  "%s: diz se a página deve consultar as certidões sozinha",
  async (_, corpo) => {
    const api = simularApi({
      empresas: [201, { empresa: EMPRESA, aviso: null }],
      oportunidades: [200, { ...corpo, consultar_certidoes: true }],
    });

    const resultado = await busca.buscarOportunidades(EMPRESA.cnpj, api);

    expect(resultado.consultarCertidoes).toBe(true);
  },
);

test("traz as certidões da empresa, para o card contar os documentos", async () => {
  const CERTIDOES = { certidao_fgts: { situacao: "regular" } };
  const api = simularApi({
    empresas: [201, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, { ...OPORTUNIDADES, certidoes: CERTIDOES }],
  });

  const resultado = await busca.buscarOportunidades(EMPRESA.cnpj, api);

  expect(resultado.certidoes).toEqual(CERTIDOES);
});

test("nenhum edital compatível", async () => {
  const api = simularApi({
    empresas: [200, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, { ...OPORTUNIDADES, total: 0, editais: [] }],
  });

  const resultado = await busca.buscarOportunidades("12345678000195", api);

  expect(resultado).toMatchObject({
    estado: "sem_editais",
    empresa: EMPRESA,
    mensagem:
      "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
    sugestao:
      "Tente ajustar as palavras-chave da empresa (o que ela vende) ou procurar em outras UFs.",
  });
});

test("empresa sem ramo: a mensagem é o motivo que a API deu", async () => {
  const api = simularApi({
    empresas: [201, { empresa: { ...EMPRESA, ramos: [] }, aviso: null }],
    oportunidades: [
      200,
      {
        ...OPORTUNIDADES,
        total: 0,
        editais: [],
        motivo_da_lista_vazia: "A empresa não tem ramo nem palavra-chave.",
      },
    ],
  });

  const resultado = await busca.buscarOportunidades("12345678000195", api);

  expect(resultado.estado).toBe("sem_editais");
  expect(resultado.mensagem).toBe("A empresa não tem ramo nem palavra-chave.");
  expect(resultado.sugestao).toBeUndefined();
});

test("o aviso de empresa que não pode licitar vai junto", async () => {
  const api = simularApi({
    empresas: [201, { empresa: EMPRESA, aviso: "Não pode licitar." }],
    oportunidades: [200, OPORTUNIDADES],
  });

  const resultado = await busca.buscarOportunidades("12345678000195", api);

  expect(resultado.aviso).toBe("Não pode licitar.");
});

test("próxima página", async () => {
  const api = simularApi({
    empresas: [200, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, { ...OPORTUNIDADES, pagina: 2, total_paginas: 3 }],
  });

  const resultado = await busca.buscarPagina(EMPRESA.cnpj, 2, api);

  expect(api.chamadas.map(({ url }) => url)).toEqual([
    "/api/v1/empresas/12345678000195/oportunidades?por_pagina=20&pagina=2",
  ]);
  expect(resultado).toEqual({
    pagina: 2,
    totalPaginas: 3,
    editais: [EDITAL],
  });
});

describe("erros", () => {
  test("CNPJ inválido, sem chamar a API", async () => {
    const api = simularApi({ empresas: [500, {}], oportunidades: [500, {}] });

    const resultado = await busca.buscarOportunidades("12.345", api);

    expect(resultado).toEqual({
      estado: "cnpj_invalido",
      mensagem: "CNPJ inválido. Confira os 14 caracteres.",
    });
    expect(api.chamadas).toEqual([]);
  });

  test("CNPJ que a API recusou (400)", async () => {
    const api = simularApi({
      empresas: [400, { erro: "CNPJ inválido: os dígitos não conferem." }],
      oportunidades: [500, {}],
    });

    const resultado = await busca.buscarOportunidades("12345678000100", api);

    expect(resultado).toEqual({
      estado: "cnpj_invalido",
      mensagem: "CNPJ inválido: os dígitos não conferem.",
    });
  });

  test("empresa não encontrada (404)", async () => {
    const api = simularApi({
      empresas: [404, { erro: "não encontrado" }],
      oportunidades: [500, {}],
    });

    const resultado = await busca.buscarOportunidades("12345678000195", api);

    expect(resultado).toEqual({
      estado: "nao_encontrada",
      mensagem: "Não achamos esse CNPJ na Receita Federal.",
    });
  });

  test.each([[502], [503], [500]])("API com problema (%p)", async (status) => {
    const api = simularApi({
      empresas: [status, { erro: "fora" }],
      oportunidades: [500, {}],
    });

    const resultado = await busca.buscarOportunidades("12345678000195", api);

    expect(resultado).toEqual({
      estado: "erro",
      mensagem:
        "A consulta está com problema agora. Tente de novo em alguns minutos.",
    });
  });

  test("rede fora", async () => {
    const api = simularApi({
      empresas: new TypeError("Failed to fetch"),
      oportunidades: [500, {}],
    });

    const resultado = await busca.buscarOportunidades("12345678000195", api);

    expect(resultado.estado).toBe("erro");
  });

  test.each([400, 404, 500])(
    "a lista de oportunidades falhou (%i)",
    async (status) => {
      const api = simularApi({
        empresas: [200, { empresa: EMPRESA, aviso: null }],
        oportunidades: [status, {}],
      });

      const resultado = await busca.buscarOportunidades("12345678000195", api);

      expect(resultado.estado).toBe("erro");
    },
  );
});

describe("buscarResumos", () => {
  function simularResumos(resposta) {
    const chamadas = [];

    async function fetch(url, opcoes = {}) {
      chamadas.push({ url, metodo: opcoes.method, corpo: opcoes.body });

      if (resposta instanceof Error) throw resposta;

      const [status, corpo] = resposta;

      return { ok: status < 400, status, json: async () => corpo };
    }

    return { fetch, chamadas };
  }

  const RESUMO = { o_que_compra: "Luvas.", quantidade_principal: null };

  test("pede os resumos dos ids e devolve { id: resumo }", async () => {
    const api = simularResumos([200, { resumos: { a: RESUMO, b: null } }]);

    expect(await busca.buscarResumos(["a", "b"], api)).toEqual({
      a: RESUMO,
      b: null,
    });
    expect(api.chamadas).toEqual([
      {
        url: "/api/v1/editais/resumos",
        metodo: "POST",
        corpo: JSON.stringify({ ids: ["a", "b"] }),
      },
    ]);
  });

  test("mais de 20 ids: divide em pedidos de 20", async () => {
    const api = simularResumos([200, { resumos: {} }]);
    const ids = Array.from({ length: 25 }, (_, n) => `id-${n}`);

    await busca.buscarResumos(ids, api);

    expect(
      api.chamadas.map(({ corpo }) => JSON.parse(corpo).ids.length),
    ).toEqual([20, 5]);
  });

  test("sem ids: não chama a API", async () => {
    const api = simularResumos([200, { resumos: {} }]);

    expect(await busca.buscarResumos([], api)).toEqual({});
    expect(api.chamadas).toEqual([]);
  });

  test.each([[[500, { erro: "x" }]], [new TypeError("rede")]])(
    "API com erro (%p): {} (o card fica com o objeto original)",
    async (resposta) => {
      expect(
        await busca.buscarResumos(["a"], simularResumos(resposta)),
      ).toEqual({});
    },
  );
});

describe("consultarCertidoes", () => {
  function simularCertidoes(resposta) {
    const chamadas = [];

    async function fetch(url, opcoes = {}) {
      chamadas.push({ url, metodo: opcoes.method });

      if (resposta instanceof Error) throw resposta;

      const [status, corpo] = resposta;

      return { ok: status < 400, status, json: async () => corpo };
    }

    return { fetch, chamadas };
  }

  const CERTIDOES = { certidao_fgts: { situacao: "regular" } };

  test("consulta pela rota de certidões e devolve as certidões e as falhas", async () => {
    const api = simularCertidoes([
      200,
      { certidoes: CERTIDOES, falhas: { cndt: "Tente de novo mais tarde." } },
    ]);

    expect(await busca.consultarCertidoes(EMPRESA.cnpj, api)).toEqual({
      certidoes: CERTIDOES,
      falhas: { cndt: "Tente de novo mais tarde." },
      erro: null,
    });
    expect(api.chamadas).toEqual([
      { url: "/api/v1/empresas/12345678000195/certidoes", metodo: "POST" },
    ]);
  });

  test("a API explicou o erro: devolve a explicação", async () => {
    const api = simularCertidoes([503, { erro: "Marque à mão." }]);

    expect(await busca.consultarCertidoes(EMPRESA.cnpj, api)).toEqual({
      certidoes: null,
      falhas: {},
      erro: "Marque à mão.",
    });
  });

  test("rede fora: mensagem genérica", async () => {
    const api = simularCertidoes(new TypeError("rede"));

    expect(await busca.consultarCertidoes(EMPRESA.cnpj, api)).toEqual({
      certidoes: null,
      falhas: {},
      erro: "Não conseguimos consultar as certidões agora.",
    });
  });
});
