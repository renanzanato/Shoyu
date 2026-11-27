import {
  ErroDaApi,
  TAMANHO_DA_PREVIA,
  acompanharEmpresa,
  buscarDocumentos,
  buscarEdital,
  buscarEditais,
  buscarEmpresa,
  buscarFunil,
  buscarResumos,
  carregarEmpresa,
  consultarCertidoes,
  consultarPrevia,
  deixarDeAcompanhar,
  enviarDocumento,
  guardarMarcados,
  lerExigencias,
  lerMarcados,
  linkDoDocumento,
  moverNoFunil,
  sair,
  situacaoDaEmpresa,
  tirarDoFunil,
} from "models/cliente.js";

// Simula o fetch do navegador: `rotas` mapeia "MÉTODO url" para [status, corpo]
// (ou um Error para falha de rede, ou função (opcoes) => [status, corpo]).
function simularApi(rotas) {
  const chamadas = [];

  async function fetch(url, opcoes = {}) {
    const metodo = opcoes.method ?? "GET";
    const corpo =
      typeof opcoes.body === "string"
        ? JSON.parse(opcoes.body)
        : (opcoes.body ?? undefined);

    chamadas.push({
      metodo,
      url,
      headers: opcoes.headers,
      corpo,
    });

    const entrada = rotas[`${metodo} ${url}`];
    if (entrada === undefined) {
      throw new Error(`Rota não simulada: ${metodo} ${url}`);
    }

    const resultado = typeof entrada === "function" ? entrada(opcoes) : entrada;
    if (resultado instanceof Error) throw resultado;

    const [status, json] = resultado;

    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => {
        if (json instanceof Error) throw json;
        return json;
      },
    };
  }

  return { fetch, chamadas };
}

// Adaptador em memória de localStorage para os testes.
function simularStorage(inicial = {}) {
  const dados = { ...inicial };

  return {
    dados,
    storage: {
      getItem: (chave) => (chave in dados ? dados[chave] : null),
      setItem: (chave, valor) => {
        dados[chave] = String(valor);
      },
    },
  };
}

const EMPRESA = {
  cnpj: "12ABC34501DE35",
  razao_social: "PAPELARIA EXEMPLO LTDA",
  nome_fantasia: null,
  cnae_principal_codigo: "4761003",
  cnae_principal_descricao: "Comércio varejista de artigos de papelaria",
  situacao_cadastral_nome: "ATIVA",
  municipio_nome: "CAMPINAS",
  uf_sigla: "SP",
  ramos: [{ id: "papelaria", nome: "Papelaria" }],
};

const MARCADOS = { balanco: { tem: true, validade: null } };

function edital(id, extra = {}) {
  return {
    id,
    objeto_compra: `aquisição de papel ${id}.`,
    resumo: null,
    orgao_razao_social: "Prefeitura de Campinas",
    valor_total_estimado: 48000,
    data_encerramento_proposta: "2026-11-28T10:00:00-03:00",
    nota: 82,
    elegibilidade: {
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo: "O prazo do PNCP ainda não acabou.",
      fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
    },
    ...extra,
  };
}

const OPORTUNIDADES = {
  total: 7,
  pagina: 1,
  por_pagina: 3,
  total_paginas: 3,
  motivo_da_lista_vazia: null,
  editais: [
    edital("e1", {
      resumo: { o_que_compra: "Papel A4 para as escolas." },
    }),
    edital("e2", {
      valor_total_estimado: null,
      data_encerramento_proposta: null,
      nota: 55,
      elegibilidade: null,
      link_pncp: "https://pncp.gov.br/app/editais/1/2026/2",
    }),
    edital("e3", { nota: 30 }),
    edital("e4", { nota: 10 }),
  ],
  fora_das_novas: [edital("e9")],
};

describe("consultarPrevia", () => {
  test("pede só 3 Oportunidades às rotas reais, respeita o limite e mostra o total real", async () => {
    const { fetch, chamadas } = simularApi({
      "POST /api/v1/empresas": [201, { empresa: EMPRESA, aviso: null }],
      "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1":
        [200, OPORTUNIDADES],
    });

    expect(TAMANHO_DA_PREVIA).toBe(3);

    const previa = await consultarPrevia("12.ABC.345/01DE-35", { fetch });

    expect(
      chamadas.map(({ metodo, url, corpo }) => ({ metodo, url, corpo })),
    ).toEqual([
      {
        metodo: "POST",
        url: "/api/v1/empresas",
        corpo: { cnpj: "12.ABC.345/01DE-35" },
      },
      {
        metodo: "GET",
        url: "/api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1",
        corpo: undefined,
      },
    ]);
    expect(previa).toEqual({
      estado: "encontrou",
      empresa: {
        cnpj: "12ABC34501DE35",
        nome: "PAPELARIA EXEMPLO LTDA",
        atividade:
          "CNAE 4761-0/03 · comércio varejista de artigos de papelaria · Ativa · CAMPINAS/SP",
      },
      aviso: null,
      total: 7,
      oportunidades: [
        {
          id: "e1",
          titulo: "Papel A4 para as escolas",
          orgao: "Prefeitura de Campinas",
          valor: "R$ 48 mil",
          prazo: "até 28/11",
          encaixe: { nota: 82, classe: "t-ok" },
          elegibilidade: {
            status: "aberto",
            texto: "Aberto para nova proposta",
            motivo: "O prazo do PNCP ainda não acabou.",
            fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
          },
        },
        {
          id: "e2",
          titulo: "Aquisição de papel e2",
          orgao: "Prefeitura de Campinas",
          valor: "valor não informado",
          prazo: "sem prazo",
          encaixe: { nota: 55, classe: "t-y" },
          elegibilidade: {
            status: "nao_avaliado",
            texto: "Prazo aberto no PNCP",
            motivo:
              "O Shoyu ainda não confere a fase deste tipo de edital na origem: vale o que o PNCP publica.",
            fonte: {
              nome: "PNCP",
              link: "https://pncp.gov.br/app/editais/1/2026/2",
            },
          },
        },
        {
          id: "e3",
          titulo: "Aquisição de papel e3",
          orgao: "Prefeitura de Campinas",
          valor: "R$ 48 mil",
          prazo: "até 28/11",
          encaixe: { nota: 30, classe: "t-n" },
          elegibilidade: {
            status: "aberto",
            texto: "Aberto para nova proposta",
            motivo: "O prazo do PNCP ainda não acabou.",
            fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
          },
        },
      ],
    });
  });

  test("empresa sem Oportunidade aberta: usa o motivo da API ou o padrão", async () => {
    const comMotivo = simularApi({
      "POST /api/v1/empresas": [
        200,
        { empresa: EMPRESA, aviso: "A empresa está BAIXADA na Receita." },
      ],
      "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1":
        [
          200,
          {
            ...OPORTUNIDADES,
            total: 0,
            total_paginas: 0,
            editais: [],
            motivo_da_lista_vazia: "Nenhum ramo identificado pelo CNAE.",
          },
        ],
    });

    expect(await consultarPrevia(EMPRESA.cnpj, comMotivo)).toEqual({
      estado: "sem_editais",
      empresa: {
        cnpj: "12ABC34501DE35",
        nome: "PAPELARIA EXEMPLO LTDA",
        atividade:
          "CNAE 4761-0/03 · comércio varejista de artigos de papelaria · Ativa · CAMPINAS/SP",
      },
      aviso: "A empresa está BAIXADA na Receita.",
      total: 0,
      oportunidades: [],
      mensagem: "Nenhum ramo identificado pelo CNAE.",
    });

    const semMotivo = simularApi({
      "POST /api/v1/empresas": [200, { empresa: EMPRESA, aviso: null }],
      "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1":
        [200, { ...OPORTUNIDADES, total: 0, editais: [] }],
    });

    expect(await consultarPrevia(EMPRESA.cnpj, semMotivo)).toMatchObject({
      estado: "sem_editais",
      mensagem:
        "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
    });
  });

  test("não acessa o armazenamento local do navegador", async () => {
    const anterior = global.localStorage;
    global.localStorage = {
      getItem: () => {
        throw new Error("Home não pode ler localStorage");
      },
      setItem: () => {
        throw new Error("Home não pode gravar localStorage");
      },
    };

    try {
      const api = simularApi({
        "POST /api/v1/empresas": [201, { empresa: EMPRESA, aviso: null }],
        "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1":
          [200, OPORTUNIDADES],
      });

      const previa = await consultarPrevia(EMPRESA.cnpj, api);
      expect(previa.estado).toBe("encontrou");
    } finally {
      if (anterior === undefined) delete global.localStorage;
      else global.localStorage = anterior;
    }
  });

  describe("validação e erros", () => {
    test.each(["12.345", "12ABC34501DEXY", "12345678000195999", ""])(
      "CNPJ inválido localmente (%p) não chega à API",
      async (digitado) => {
        const api = simularApi({});

        expect(await consultarPrevia(digitado, api)).toEqual({
          estado: "cnpj_invalido",
          mensagem: "CNPJ inválido. Confira os 14 caracteres.",
        });
        expect(api.chamadas).toEqual([]);
      },
    );

    test("dígito verificador errado (400): devolve a explicação da API", async () => {
      const api = simularApi({
        "POST /api/v1/empresas": [
          400,
          { erro: "CNPJ inválido: confira os dígitos." },
        ],
      });

      expect(await consultarPrevia("12ABC34501DE36", api)).toEqual({
        estado: "cnpj_invalido",
        mensagem: "CNPJ inválido: confira os dígitos.",
      });
    });

    test("empresa não encontrada (404)", async () => {
      const api = simularApi({
        "POST /api/v1/empresas": [404, { erro: "não achou" }],
      });

      expect(await consultarPrevia(EMPRESA.cnpj, api)).toEqual({
        estado: "nao_encontrada",
        mensagem: "Não achamos esse CNPJ na Receita Federal.",
      });
    });

    test.each([
      [
        "a Receita fora do ar (503)",
        { "POST /api/v1/empresas": [503, { erro: "fora" }] },
      ],
      ["a rede caiu", { "POST /api/v1/empresas": new Error("rede") }],
      [
        "as Oportunidades falharam",
        {
          "POST /api/v1/empresas": [201, { empresa: EMPRESA, aviso: null }],
          "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1":
            [500, {}],
        },
      ],
    ])("indisponível (%s)", async (_, rotas) => {
      expect(await consultarPrevia(EMPRESA.cnpj, simularApi(rotas))).toEqual({
        estado: "erro",
        mensagem:
          "A consulta está com problema agora. Tente de novo em alguns minutos.",
      });
    });
  });
});

describe("chamadas HTTP uniformes e tratamento de erro", () => {
  test("buscarEmpresa, buscarEditais, buscarEdital, lerExigencias, consultarCertidoes, deixarDeAcompanhar e sair", async () => {
    const { fetch, chamadas } = simularApi({
      "POST /api/v1/empresas": [200, { empresa: EMPRESA, aviso: null }],
      "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=30&pagina=2":
        [200, { editais: [], pagina: 2, total_paginas: 2, total: 0 }],
      "GET /api/v1/editais/edital-1": [200, { id: "edital-1" }],
      "POST /api/v1/editais/edital-1/exigencias": [200, { situacao: "lidas" }],
      "POST /api/v1/empresas/12ABC34501DE35/certidoes": [
        200,
        { certidoes: {}, falhas: {} },
      ],
      "DELETE /api/v1/minha-empresa": [200, { ok: true }],
      "DELETE /api/v1/sessao": [200, { ok: true }],
    });

    expect(await buscarEmpresa(EMPRESA.cnpj, { fetch })).toEqual({
      empresa: EMPRESA,
      aviso: null,
    });
    expect(await buscarEditais(EMPRESA.cnpj, 2, { fetch })).toMatchObject({
      pagina: 2,
    });
    expect(await buscarEdital("edital-1", { fetch })).toEqual({
      id: "edital-1",
    });
    expect(await lerExigencias("edital-1", { fetch })).toEqual({
      situacao: "lidas",
    });
    expect(await consultarCertidoes(EMPRESA.cnpj, { fetch })).toEqual({
      certidoes: {},
      falhas: {},
    });
    await deixarDeAcompanhar({ fetch });
    await sair({ fetch });

    expect(chamadas.map(({ metodo, url }) => `${metodo} ${url}`)).toEqual([
      "POST /api/v1/empresas",
      "GET /api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=30&pagina=2",
      "GET /api/v1/editais/edital-1",
      "POST /api/v1/editais/edital-1/exigencias",
      "POST /api/v1/empresas/12ABC34501DE35/certidoes",
      "DELETE /api/v1/minha-empresa",
      "DELETE /api/v1/sessao",
    ]);
  });

  test("erro da API sem JSON ou com explicação lança ErroDaApi uniforme", async () => {
    const comExplicacao = simularApi({
      "POST /api/v1/editais/e1/exigencias": [503, { erro: "IA indisponível." }],
    });

    await expect(lerExigencias("e1", comExplicacao)).rejects.toMatchObject({
      status: 503,
      message: "IA indisponível.",
      explicacao: "IA indisponível.",
    });

    const semJson = simularApi({
      "GET /api/v1/editais/e1": [502, new SyntaxError("html")],
    });

    const chamada = buscarEdital("e1", semJson);
    await expect(chamada).rejects.toBeInstanceOf(ErroDaApi);
    await expect(chamada).rejects.toMatchObject({
      status: 502,
      message: "A API respondeu 502.",
      explicacao: null,
    });
  });
});

describe("buscarResumos", () => {
  const RESUMO = { o_que_compra: "Luvas.", quantidade_principal: null };

  test("divide pedidos acima de 20 ids e junta os resultados", async () => {
    const lotes = [];
    const { fetch } = simularApi({
      "POST /api/v1/editais/resumos": (opcoes) => {
        const { ids } = JSON.parse(opcoes.body);
        lotes.push(ids.length);
        return [200, { resumos: { [ids[0]]: RESUMO } }];
      },
    });
    const ids = Array.from({ length: 25 }, (_, i) => `id-${i}`);

    const resultado = await buscarResumos(ids, { fetch });

    expect(lotes).toEqual([20, 5]);
    expect(resultado).toEqual({ "id-0": RESUMO, "id-20": RESUMO });
  });

  test("sem ids: não chama a API", async () => {
    const api = simularApi({});

    expect(await buscarResumos([], api)).toEqual({});
    expect(api.chamadas).toEqual([]);
  });

  test("falha em um lote não derruba os demais", async () => {
    let tentativa = 0;
    const { fetch } = simularApi({
      "POST /api/v1/editais/resumos": () => {
        tentativa += 1;
        if (tentativa === 1) return [500, { erro: "falhou" }];
        return [200, { resumos: { "id-20": RESUMO } }];
      },
    });
    const ids = Array.from({ length: 21 }, (_, i) => `id-${i}`);

    expect(await buscarResumos(ids, { fetch })).toEqual({ "id-20": RESUMO });
  });
});

describe("Funil e documentos", () => {
  const ARQUIVO = { name: "cnd federal.pdf", size: 10 };

  test("buscarFunil, moverNoFunil e tirarDoFunil", async () => {
    const { fetch, chamadas } = simularApi({
      "GET /api/v1/minha-empresa/funil": [
        200,
        { etapas: [], itens: [], descartados: [] },
      ],
      "PUT /api/v1/minha-empresa/funil/e1": [200, { ok: true }],
      "DELETE /api/v1/minha-empresa/funil/e1": [200, { ok: true }],
    });

    await buscarFunil({ fetch });
    await moverNoFunil("e1", "analisando", { fetch });
    await tirarDoFunil("e1", { fetch });

    expect(
      chamadas.map(({ metodo, url, corpo }) => ({ metodo, url, corpo })),
    ).toEqual([
      { metodo: "GET", url: "/api/v1/minha-empresa/funil", corpo: undefined },
      {
        metodo: "PUT",
        url: "/api/v1/minha-empresa/funil/e1",
        corpo: { etapa: "analisando" },
      },
      {
        metodo: "DELETE",
        url: "/api/v1/minha-empresa/funil/e1",
        corpo: undefined,
      },
    ]);
  });

  test("buscarDocumentos e linkDoDocumento", async () => {
    const { fetch } = simularApi({
      "GET /api/v1/minha-empresa/documentos": [200, { documentos: [] }],
    });

    expect(await buscarDocumentos({ fetch })).toEqual({ documentos: [] });
    expect(linkDoDocumento("certidao_federal")).toBe(
      "/api/v1/minha-empresa/documentos/certidao_federal",
    );
  });

  test("enviarDocumento manda o PDF cru, com nome e validade opcional, e lança ErroDaApi na recusa", async () => {
    const item = { tipo: "certidao_federal", situacao: "valida" };
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa/documentos/certidao_federal?nome=cnd+federal.pdf&validade=2027-03-31":
        [200, item],
      "PUT /api/v1/minha-empresa/documentos/balanco?nome=cnd+federal.pdf": [
        415,
        { erro: "Envie o documento em PDF." },
      ],
    });

    expect(
      await enviarDocumento("certidao_federal", ARQUIVO, "2027-03-31", {
        fetch,
      }),
    ).toEqual(item);
    expect(chamadas[0]).toEqual({
      metodo: "PUT",
      url: "/api/v1/minha-empresa/documentos/certidao_federal?nome=cnd+federal.pdf&validade=2027-03-31",
      headers: { "Content-Type": "application/pdf" },
      corpo: ARQUIVO,
    });

    const recusa = enviarDocumento("balanco", ARQUIVO, null, { fetch });
    await expect(recusa).rejects.toBeInstanceOf(ErroDaApi);
    await expect(recusa).rejects.toThrow("Envie o documento em PDF.");
  });
});

describe("empresa acompanhada e marcações (rede + armazenamento injetáveis)", () => {
  const OUTRO_CNPJ = "26546841000192";
  const DO_NAVEGADOR = { alvaras: { tem: true, validade: null } };

  test("carregarEmpresa: logado, anônimo (401) e rede fora", async () => {
    expect(
      await carregarEmpresa(
        simularApi({
          "GET /api/v1/minha-empresa": [
            200,
            { empresa: EMPRESA, aviso: null, marcados: MARCADOS },
          ],
        }),
      ),
    ).toEqual({
      logado: true,
      empresa: EMPRESA,
      aviso: null,
      marcados: MARCADOS,
    });

    expect(
      await carregarEmpresa(
        simularApi({
          "GET /api/v1/minha-empresa": [401, { erro: "Entre no Shoyu." }],
        }),
      ),
    ).toEqual({
      logado: false,
      empresa: null,
      aviso: null,
      marcados: {},
    });

    expect(
      await carregarEmpresa(
        simularApi({
          "GET /api/v1/minha-empresa": new Error("sem rede"),
        }),
      ),
    ).toEqual({
      logado: false,
      empresa: null,
      aviso: null,
      marcados: {},
    });
  });

  test("acompanharEmpresa migra marcações válidas do storage quando o servidor ainda não tem", async () => {
    const { storage } = simularStorage({
      [`shoyu:documentos:${EMPRESA.cnpj}`]: JSON.stringify({
        balanco: { tem: true, validade: "amanhã" },
        passaporte: { tem: true, validade: null },
        alvaras: "invalido",
      }),
    });
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: {} },
      ],
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: MARCADOS }],
    });

    const estado = await acompanharEmpresa(EMPRESA.cnpj, { fetch, storage });

    expect(chamadas).toEqual([
      {
        metodo: "PUT",
        url: "/api/v1/minha-empresa",
        headers: { "Content-Type": "application/json" },
        corpo: { cnpj: EMPRESA.cnpj },
      },
      {
        metodo: "PUT",
        url: "/api/v1/minha-empresa/marcados",
        headers: { "Content-Type": "application/json" },
        corpo: { marcados: MARCADOS },
      },
    ]);
    expect(estado).toEqual({
      logado: true,
      empresa: EMPRESA,
      aviso: null,
      marcados: MARCADOS,
    });
  });

  test("acompanharEmpresa não sobrescreve marcações que o servidor já tem", async () => {
    const { storage } = simularStorage({
      [`shoyu:documentos:${EMPRESA.cnpj}`]: JSON.stringify(DO_NAVEGADOR),
    });
    const { fetch, chamadas } = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: MARCADOS },
      ],
    });

    const estado = await acompanharEmpresa(EMPRESA.cnpj, { fetch, storage });

    expect(chamadas).toHaveLength(1);
    expect(estado.marcados).toEqual(MARCADOS);
  });

  test("acompanharEmpresa sem marcações locais ou com storage indisponível funciona e propaga erro da API", async () => {
    const ok = simularApi({
      "PUT /api/v1/minha-empresa": [
        200,
        { empresa: EMPRESA, aviso: null, marcados: {} },
      ],
    });
    expect(
      await acompanharEmpresa(EMPRESA.cnpj, { fetch: ok.fetch, storage: null }),
    ).toEqual({
      logado: true,
      empresa: EMPRESA,
      aviso: null,
      marcados: {},
    });

    const naoAutorizado = simularApi({
      "PUT /api/v1/minha-empresa": [401, { erro: "Entre no Shoyu." }],
    });
    await expect(
      acompanharEmpresa(EMPRESA.cnpj, {
        fetch: naoAutorizado.fetch,
        storage: null,
      }),
    ).rejects.toThrow("Entre no Shoyu.");
  });

  test.each([
    ["ainda conferindo", undefined, EMPRESA.cnpj, "conferindo"],
    ["não entrou", { logado: false, empresa: null }, EMPRESA.cnpj, "anonimo"],
    ["é a dele", { logado: true, empresa: EMPRESA }, EMPRESA.cnpj, "minha"],
    ["é outra", { logado: true, empresa: EMPRESA }, OUTRO_CNPJ, "outra"],
    [
      "ainda sem empresa",
      { logado: true, empresa: null },
      EMPRESA.cnpj,
      "outra",
    ],
  ])("situacaoDaEmpresa: %s", (_, estado, cnpj, esperado) => {
    expect(situacaoDaEmpresa(estado, cnpj)).toBe(esperado);
  });

  test("lerMarcados e guardarMarcados decidem entre servidor e armazenamento local", async () => {
    const minha = { logado: true, empresa: EMPRESA, marcados: MARCADOS };
    const { storage, dados } = simularStorage({
      [`shoyu:documentos:${EMPRESA.cnpj}`]: JSON.stringify(DO_NAVEGADOR),
      [`shoyu:documentos:${OUTRO_CNPJ}`]: JSON.stringify(DO_NAVEGADOR),
    });

    // Empresa acompanhada: lê do estado do servidor e grava via API sem tocar no storage.
    expect(lerMarcados(minha, EMPRESA.cnpj, { storage })).toEqual(MARCADOS);

    const api = simularApi({
      "PUT /api/v1/minha-empresa/marcados": [200, { marcados: DO_NAVEGADOR }],
    });
    expect(
      await guardarMarcados(minha, EMPRESA.cnpj, DO_NAVEGADOR, {
        fetch: api.fetch,
        storage,
      }),
    ).toEqual(DO_NAVEGADOR);
    expect(api.chamadas).toHaveLength(1);

    // Outra empresa ou anônimo: lê e grava no storage, sem chamar a API.
    const semRede = simularApi({});
    expect(lerMarcados(minha, OUTRO_CNPJ, { storage })).toEqual(DO_NAVEGADOR);
    expect(
      lerMarcados({ logado: false, empresa: null }, OUTRO_CNPJ, { storage }),
    ).toEqual(DO_NAVEGADOR);

    const novo = { balanco: { tem: true, validade: "2027-01-01" } };
    expect(
      await guardarMarcados(minha, OUTRO_CNPJ, novo, {
        fetch: semRede.fetch,
        storage,
      }),
    ).toEqual(novo);
    expect(semRede.chamadas).toEqual([]);
    expect(JSON.parse(dados[`shoyu:documentos:${OUTRO_CNPJ}`])).toEqual(novo);
  });

  test("storage estragado, ausente ou bloqueado devolve {} e não lança", async () => {
    const anonimo = { logado: false, empresa: null };

    const corrompido = simularStorage({
      [`shoyu:documentos:${OUTRO_CNPJ}`]: "{não é json",
    });
    expect(lerMarcados(anonimo, OUTRO_CNPJ, corrompido)).toEqual({});

    const lista = simularStorage({
      [`shoyu:documentos:${OUTRO_CNPJ}`]: "[]",
    });
    expect(lerMarcados(anonimo, OUTRO_CNPJ, lista)).toEqual({});

    expect(lerMarcados(anonimo, OUTRO_CNPJ, { storage: null })).toEqual({});
    await expect(
      guardarMarcados(anonimo, OUTRO_CNPJ, MARCADOS, { storage: null }),
    ).resolves.toEqual(MARCADOS);

    const bloqueado = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("bloqueado");
      },
    };
    expect(lerMarcados(anonimo, OUTRO_CNPJ, { storage: bloqueado })).toEqual(
      {},
    );
    await expect(
      guardarMarcados(anonimo, OUTRO_CNPJ, MARCADOS, { storage: bloqueado }),
    ).resolves.toEqual(MARCADOS);
  });

  test("guardarMarcados na empresa acompanhada propaga ErroDaApi quando o servidor recusa", async () => {
    const minha = { logado: true, empresa: EMPRESA, marcados: MARCADOS };
    const api = simularApi({
      "PUT /api/v1/minha-empresa/marcados": [409, { erro: "Escolha." }],
    });

    const promessa = guardarMarcados(minha, EMPRESA.cnpj, MARCADOS, api);
    await expect(promessa).rejects.toBeInstanceOf(ErroDaApi);
    await expect(promessa).rejects.toThrow("Escolha.");
  });
});
