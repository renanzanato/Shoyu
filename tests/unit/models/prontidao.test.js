const prontidao = require("../../../models/prontidao.js");

const {
  CATEGORIAS,
  CERTIDOES_AUTOMATICAS,
  DOCUMENTOS,
  DOCUMENTOS_DA_EMPRESA,
  ErroMarcadosInvalidos,
  TAMANHO_MAXIMO_DO_PDF,
  TEXTOS_DA_SITUACAO,
  VERSAO_DAS_EXIGENCIAS,
  aplicarDocumentoEnviado,
  buscarDocumentoDaEmpresa,
  dataBrasileira,
  dataEmBrasilia,
  dataValida,
  exigenciasParaLista,
  montarChecklist,
  montarDocumentoDaEmpresa,
  montarListaDaEmpresa,
  normalizarMarcados,
  reverterMarcacao,
  unirMarcados,
  validarMarcados,
  verificar,
} = prontidao;

const EMPRESA_ATIVA = {
  pode_licitar: true,
  situacao_cadastral_nome: "ATIVA",
  porte_id: 1,
  ramos: ["saude"],
};

// Meio-dia em Brasília (UTC-3) do dia dado.
function meioDia(data) {
  return new Date(`${data}T15:00:00Z`);
}

// Situação de hoje, pela montagem do documento que o painel recebe.
function situacao(enviado, hoje) {
  return montarDocumentoDaEmpresa(
    buscarDocumentoDaEmpresa("certidao_federal"),
    { enviado, hoje },
  ).situacao;
}

const PRAZO = "2026-12-10T13:00:00.000Z";
const HOJE = new Date("2026-11-18T12:00:00.000Z");

function exigencia(documento, campos = {}) {
  return {
    categoria: DOCUMENTOS[documento]?.categoria ?? "proposta",
    descricao: `Exigência de ${documento}`,
    trecho: `trecho de ${documento}`,
    pagina: 1,
    documento,
    ...campos,
  };
}

function montar(
  exigencias,
  {
    marcados = {},
    certidoes = {},
    empresa = EMPRESA_ATIVA,
    prazo = PRAZO,
    hoje = HOJE,
  } = {},
) {
  return montarChecklist({
    exigencias,
    empresa,
    marcados,
    certidoes,
    prazo,
    hoje,
  });
}

describe("catálogo único de documentos", () => {
  const TIPOS_DA_EMPRESA = [
    "certidao_federal",
    "certidao_fgts",
    "certidao_trabalhista",
    "certidao_estadual",
    "certidao_municipal",
    "certidao_falencia",
    "balanco",
    "contrato_social",
    "atestado_capacidade",
  ];

  test("todo documento tem tipo, nome, categoria válida e flags booleanas", () => {
    for (const [id, documento] of Object.entries(DOCUMENTOS)) {
      expect(documento.tipo).toBe(id);
      expect(typeof documento.nome).toBe("string");
      expect(documento.nome.length).toBeGreaterThan(3);
      expect(Object.keys(CATEGORIAS)).toContain(documento.categoria);
      expect(typeof documento.temValidade).toBe("boolean");
      expect(typeof documento.automatica).toBe("boolean");
      expect(typeof documento.conferido).toBe("boolean");
      expect(typeof documento.preparar).toBe("boolean");
    }
  });

  test("tem 'outro' para exigências fora do catálogo e limite único de PDF de 5 MB", () => {
    expect(DOCUMENTOS.outro).toBeDefined();
    expect(TAMANHO_MAXIMO_DO_PDF).toBe(5 * 1024 * 1024);
  });

  test("garantia da proposta usa nome consistente e é item preparado por licitação", () => {
    expect(DOCUMENTOS.garantia).toMatchObject({
      tipo: "garantia",
      nome: "Garantia da proposta",
      categoria: "proposta",
      preparar: true,
      temValidade: false,
    });
  });

  test("itens preparados por licitação incluem visita técnica, declarações, proposta e garantia da proposta", () => {
    const preparados = Object.values(DOCUMENTOS)
      .filter((documento) => documento.preparar)
      .map(({ tipo }) => tipo);

    expect(preparados).toEqual([
      "visita_tecnica",
      "declaracoes",
      "proposta",
      "garantia",
    ]);
  });

  test("os 9 documentos guardados pela empresa vêm do catálogo único, na ordem certa e sem divergência", () => {
    expect(DOCUMENTOS_DA_EMPRESA.map(({ tipo }) => tipo)).toEqual(
      TIPOS_DA_EMPRESA,
    );

    for (const item of DOCUMENTOS_DA_EMPRESA) {
      const doCatalogo = DOCUMENTOS[item.tipo];
      expect(item).toBe(doCatalogo);
      expect(item.nome).toBe(doCatalogo.nome);
      expect(item.temValidade).toBe(doCatalogo.temValidade);
      expect(item.comoObter).toBeTruthy();
    }
  });

  test("as certidões automáticas saem do catálogo único", () => {
    expect(CERTIDOES_AUTOMATICAS).toEqual([
      "certidao_federal",
      "certidao_fgts",
      "certidao_trabalhista",
    ]);

    for (const tipo of CERTIDOES_AUTOMATICAS) {
      expect(DOCUMENTOS[tipo].automatica).toBe(true);
      expect(DOCUMENTOS[tipo].temValidade).toBe(true);
      expect(DOCUMENTOS[tipo].comoObter.site).toMatch(/^https:\/\//);
    }
  });

  test.each(TIPOS_DA_EMPRESA)(
    "%s: orientação de obtenção (site oficial ou passo a passo)",
    (tipo) => {
      const documento = buscarDocumentoDaEmpresa(tipo);

      expect(documento).not.toBeNull();
      if (documento.comoObter.site) {
        expect(documento.comoObter.site).toMatch(/^https:\/\//);
        expect(montarDocumentoDaEmpresa(documento).comoObter).toBe(
          documento.comoObter.site,
        );
      } else {
        expect(documento.comoObter.passos.length).toBeGreaterThan(0);
        expect(montarDocumentoDaEmpresa(documento).comoObter).toBe(
          `/documentos/como-obter/${tipo}`,
        );
      }
    },
  );

  test("as certidões guardadas têm validade; contrato, balanço e atestado não", () => {
    const comValidade = DOCUMENTOS_DA_EMPRESA.filter(
      (documento) => documento.temValidade,
    ).map(({ tipo }) => tipo);

    expect(comValidade).toEqual(
      TIPOS_DA_EMPRESA.filter((tipo) => tipo.startsWith("certidao_")),
    );
  });

  test("buscarDocumentoDaEmpresa devolve null para desconhecidos ou nomes do Object.prototype", () => {
    expect(buscarDocumentoDaEmpresa("passaporte")).toBeNull();
    expect(buscarDocumentoDaEmpresa("toString")).toBeNull();
    expect(buscarDocumentoDaEmpresa("garantia")).toBeNull();
  });

  test("nenhum texto do catálogo usa emoji", () => {
    expect(JSON.stringify(DOCUMENTOS)).not.toMatch(
      /\p{Extended_Pictographic}/u,
    );
  });
});

describe("datas no fuso de Brasília", () => {
  test.each([
    ["2027-04-01T02:59:59.000Z", "2027-03-31"],
    ["2027-04-01T03:00:00.000Z", "2027-04-01"],
    ["2026-11-18T15:00:00.000Z", "2026-11-18"],
  ])("dataEmBrasilia(%s) = %s", (instante, esperado) => {
    expect(dataEmBrasilia(instante)).toBe(esperado);
  });

  test("dataBrasileira formata AAAA-MM-DD para DD/MM/AAAA", () => {
    expect(dataBrasileira("2027-03-31")).toBe("31/03/2027");
    expect(dataBrasileira(null)).toBe("—");
  });

  test.each([
    ["2027-03-31", true],
    ["2028-02-29", true],
    ["2027-02-29", false],
    ["2027-02-30", false],
    ["31/03/2027", false],
    ["", false],
    [null, false],
    [20270331, false],
  ])("dataValida(%p) = %p", (entrada, esperado) => {
    expect(dataValida(entrada)).toBe(esperado);
  });
});

describe("calcularSituacao (regras de validade e fuso de Brasília)", () => {
  const CERTIDAO = { tipo: "certidao_federal", validade: "2027-03-31" };

  test.each([
    ["sem documento (null)", null, meioDia("2027-01-10"), "faltando"],
    ["sem documento (undefined)", undefined, meioDia("2027-01-10"), "faltando"],
    [
      "sem validade (contrato social)",
      { tipo: "contrato_social", validade: null },
      meioDia("2030-01-01"),
      "valida",
    ],
    ["validade distante", CERTIDAO, meioDia("2027-01-10"), "valida"],
    [
      "16 dias antes (ainda não é aviso)",
      CERTIDAO,
      meioDia("2027-03-15"),
      "valida",
    ],
    [
      "exatamente 15 dias antes",
      CERTIDAO,
      meioDia("2027-03-16"),
      "vence_em_breve",
    ],
    ["1 dia antes", CERTIDAO, meioDia("2027-03-30"), "vence_em_breve"],
    ["no dia do vencimento", CERTIDAO, meioDia("2027-03-31"), "vence_em_breve"],
    [
      "23h59 em Brasília no dia do vencimento (02:59Z do dia seguinte)",
      CERTIDAO,
      new Date("2027-04-01T02:59:59Z"),
      "vence_em_breve",
    ],
    [
      "00h01 em Brasília no dia seguinte (03:01Z)",
      CERTIDAO,
      new Date("2027-04-01T03:01:00Z"),
      "vencida",
    ],
    ["um dia depois", CERTIDAO, meioDia("2027-04-01"), "vencida"],
    ["muito tempo depois", CERTIDAO, meioDia("2028-01-01"), "vencida"],
    ["hoje como texto ISO", CERTIDAO, "2027-04-01T15:00:00Z", "vencida"],
    [
      "hoje como timestamp numérico",
      CERTIDAO,
      Date.parse("2027-01-10T15:00:00Z"),
      "valida",
    ],
  ])("%s", (_, documento, hoje, esperado) => {
    expect(situacao(documento, hoje)).toBe(esperado);
  });

  test("não muta o documento recebido", () => {
    const copia = { ...CERTIDAO };
    situacao(copia, meioDia("2027-04-01"));
    expect(copia).toEqual(CERTIDAO);
  });

  test("textos e resumo das situações", () => {
    expect(TEXTOS_DA_SITUACAO).toEqual({
      valida: "Válida",
      vence_em_breve: "Vence em breve",
      vencida: "Vencida",
      faltando: "Faltando",
    });

    const { resumo } = montarListaDaEmpresa({
      enviadosPorTipo: new Map([
        ["contrato_social", { validade: null }],
        ["certidao_federal", { validade: "2026-11-20" }],
      ]),
      hoje: meioDia("2026-11-18"),
    });
    const total = DOCUMENTOS_DA_EMPRESA.length;

    expect(resumo).toEqual({
      valida: 1,
      vence_em_breve: 1,
      vencida: 0,
      faltando: total - 2,
    });
  });
});

describe("documentos da empresa com certidões automáticas", () => {
  const HOJE_BR = new Date("2026-11-21T12:00:00-03:00");

  test("certidão automática regular prevalece sobre PDF antigo vencido", () => {
    const item = montarDocumentoDaEmpresa(
      buscarDocumentoDaEmpresa("certidao_fgts"),
      {
        enviado: {
          nomeArquivo: "fgts.pdf",
          validade: "2026-10-31",
          enviadoEm: "2026-01-10T12:00:00.000Z",
          tamanho: 100,
        },
        certidao: {
          situacao: "regular",
          validade: "2027-01-31",
          comprovante: "https://exemplo.test/certidao",
        },
        hoje: HOJE_BR,
      },
    );

    expect(item).toMatchObject({
      tipo: "certidao_fgts",
      situacao: "valida",
      enviado: { validade: "2026-10-31" },
      consultada: { validade: "2027-01-31" },
    });
  });

  test("certidão automática vencida aparece como vencida e certidão irregular não conta como válida", () => {
    const { documentos, resumo } = montarListaDaEmpresa({
      enviadosPorTipo: new Map(),
      certidoes: {
        certidao_federal: {
          situacao: "regular",
          validade: "2026-11-20",
          comprovante: null,
        },
        certidao_trabalhista: {
          situacao: "irregular",
          validade: null,
          comprovante: null,
        },
      },
      hoje: HOJE_BR,
    });

    const federal = documentos.find((d) => d.tipo === "certidao_federal");
    const trabalhista = documentos.find(
      (d) => d.tipo === "certidao_trabalhista",
    );

    expect(federal.situacao).toBe("vencida");
    expect(trabalhista.situacao).toBe("faltando");
    expect(trabalhista).not.toHaveProperty("consultada");
    expect(resumo).toEqual({
      valida: 0,
      vence_em_breve: 0,
      vencida: 1,
      faltando: 8,
    });
  });
});

describe("exigenciasParaLista (normalização de versão)", () => {
  test("versão atual com situação lidas projeta categoria, documento e descrição", () => {
    expect(
      exigenciasParaLista({
        versao: VERSAO_DAS_EXIGENCIAS,
        situacao: "lidas",
        exigencias: [
          {
            categoria: "economica",
            documento: "balanco",
            descricao: "Balanço patrimonial.",
            trecho: "trecho longo",
            pagina: 4,
          },
        ],
      }),
    ).toEqual([
      {
        categoria: "economica",
        documento: "balanco",
        descricao: "Balanço patrimonial.",
      },
    ]);
  });

  test.each([
    ["null", null],
    [
      "versão antiga",
      { versao: VERSAO_DAS_EXIGENCIAS - 1, situacao: "lidas", exigencias: [] },
    ],
    [
      "não lidas",
      {
        versao: VERSAO_DAS_EXIGENCIAS,
        situacao: "sem_exigencias",
        exigencias: [],
      },
    ],
  ])("%s → null", (_, entrada) => {
    expect(exigenciasParaLista(entrada)).toBeNull();
  });
});

describe("marcações: validação, normalização, união e atualização otimista", () => {
  test("aceita documentos do catálogo e chaves outro:<descrição>", () => {
    const validos = {
      balanco: { tem: true, validade: null },
      certidao_estadual: { tem: true, validade: "2027-03-31" },
      garantia: { tem: false, validade: null },
      "outro:registro na anvisa": { tem: true, validade: null },
    };

    expect(validarMarcados(validos)).toEqual(validos);
  });

  test.each([
    ["não é objeto", []],
    ["null", null],
    ["documento desconhecido", { passaporte: { tem: true, validade: null } }],
    ["tem não é booleano", { balanco: { tem: "sim", validade: null } }],
    [
      "validade fora do formato",
      { balanco: { tem: true, validade: "31/03/2027" } },
    ],
    [
      "validade inexistente",
      { balanco: { tem: true, validade: "2027-02-30" } },
    ],
    ["campo extra", { balanco: { tem: true, validade: null, obs: "x" } }],
    ["outro: sem descrição", { "outro:": { tem: true, validade: null } }],
    [
      "outro: descrição acima de 500",
      { [`outro:${"a".repeat(501)}`]: { tem: true, validade: null } },
    ],
    [
      "acima de 500 marcações",
      Object.fromEntries(
        Array.from({ length: 501 }, (_, i) => [
          `outro:documento ${i}`,
          { tem: true, validade: null },
        ]),
      ),
    ],
  ])("validarMarcados recusa %s", (_, invalidos) => {
    expect(() => validarMarcados(invalidos)).toThrow(ErroMarcadosInvalidos);
  });

  test("normalizarMarcados mantém entradas válidas e descarta sujeira do navegador", () => {
    expect(
      normalizarMarcados({
        balanco: { tem: true, validade: null },
        certidao_fgts: { tem: true, validade: "2027-03-31" },
        certidao_estadual: { tem: true, validade: "invalida" },
        "outro:cadastro no cnes": { tem: true, validade: null },
        passaporte: { tem: true, validade: null },
        contrato_social: "sim",
        "outro:": { tem: true, validade: null },
      }),
    ).toEqual({
      balanco: { tem: true, validade: null },
      certidao_fgts: { tem: true, validade: "2027-03-31" },
      certidao_estadual: { tem: true, validade: null },
      "outro:cadastro no cnes": { tem: true, validade: null },
    });
    expect(normalizarMarcados(null)).toEqual({});
    expect(normalizarMarcados([])).toEqual({});
  });

  test("unirMarcados combina manuais e PDFs com precedência dos PDFs", () => {
    const manuais = {
      alvaras: { tem: true, validade: "2027-05-01" },
      certidao_estadual: { tem: true, validade: "2026-10-01" },
    };
    const pdfs = {
      certidao_estadual: { tem: true, validade: "2027-06-01" },
      balanco: { tem: true, validade: null },
    };

    expect(unirMarcados(manuais, pdfs)).toEqual({
      alvaras: { tem: true, validade: "2027-05-01" },
      certidao_estadual: { tem: true, validade: "2027-06-01" },
      balanco: { tem: true, validade: null },
    });
  });

  test("aplicarDocumentoEnviado e reverterMarcacao preservam mudanças concorrentes", () => {
    const antes = { contrato_social: { tem: true, validade: null } };

    // Duas alterações em andamento: balanco (falha) e certidao_estadual (passa).
    const comBalanco = aplicarDocumentoEnviado(antes, "balanco", "2027-01-01");
    expect(comBalanco.balanco).toEqual({ tem: true, validade: null });

    const comEstadual = aplicarDocumentoEnviado(
      comBalanco,
      "certidao_estadual",
      "2027-06-30",
    );
    expect(comEstadual.certidao_estadual).toEqual({
      tem: true,
      validade: "2027-06-30",
    });

    // Reverte só balanco: certidao_estadual continua intacta.
    expect(reverterMarcacao(comEstadual, antes, "balanco")).toEqual({
      contrato_social: { tem: true, validade: null },
      certidao_estadual: { tem: true, validade: "2027-06-30" },
    });

    // Se o tipo já existia antes, restaura o valor anterior só dele.
    const trocandoContrato = aplicarDocumentoEnviado(
      comEstadual,
      "contrato_social",
      null,
    );
    expect(
      reverterMarcacao(
        {
          ...trocandoContrato,
          contrato_social: { tem: true, validade: "2028-01-01" },
        },
        antes,
        "contrato_social",
      ),
    ).toEqual({
      ...comEstadual,
      contrato_social: { tem: true, validade: null },
    });
  });
});

describe("montarChecklist (tabela de regras de Prontidão e prazos em Brasília)", () => {
  function certidao(campos = {}) {
    return {
      documento: "certidao_fgts",
      situacao: "regular",
      tipo: "negativa",
      validade: "2026-12-16",
      emissao: "2026-11-17",
      codigo: "2026111",
      comprovante: "https://www.exemplo.com/comprovante",
      consultada_em: "2026-11-18T12:00:00.000Z",
      ...campos,
    };
  }

  test.each([
    [
      "CNPJ de empresa ativa",
      "cnpj",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "conferido",
    ],
    [
      "CNPJ de empresa baixada",
      "cnpj",
      {},
      {},
      {
        ...EMPRESA_ATIVA,
        pode_licitar: false,
        situacao_cadastral_nome: "BAIXADA",
      },
      PRAZO,
      "problema",
    ],
    [
      "sem marcação (balanço)",
      "balanco",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "falta",
    ],
    [
      "marcado sem validade",
      "balanco",
      { balanco: { tem: true, validade: null } },
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "tenho",
    ],
    [
      "marcado vencendo no dia do prazo",
      "certidao_fgts",
      { certidao_fgts: { tem: true, validade: "2026-12-10" } },
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "tenho",
    ],
    [
      "marcado vencendo antes do prazo",
      "certidao_fgts",
      { certidao_fgts: { tem: true, validade: "2026-12-01" } },
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "vencido",
    ],
    [
      "prazo às 23h em Brasília (02:00Z do dia seguinte): validade do dia anterior ainda vale",
      "certidao_fgts",
      { certidao_fgts: { tem: true, validade: "2026-12-09" } },
      {},
      EMPRESA_ATIVA,
      "2026-12-10T02:00:00.000Z",
      "tenho",
    ],
    [
      "prazo às 00h em Brasília (03:00Z): validade do dia anterior já venceu",
      "certidao_fgts",
      { certidao_fgts: { tem: true, validade: "2026-12-09" } },
      {},
      EMPRESA_ATIVA,
      "2026-12-10T03:00:00.000Z",
      "vencido",
    ],
    [
      "sem prazo no edital usa hoje em Brasília",
      "certidao_trabalhista",
      { certidao_trabalhista: { tem: true, validade: "2026-11-18" } },
      {},
      EMPRESA_ATIVA,
      null,
      "tenho",
    ],
    [
      "declarações sem marcar",
      "declaracoes",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "preparar",
    ],
    [
      "proposta sem marcar",
      "proposta",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "preparar",
    ],
    [
      "visita técnica sem marcar",
      "visita_tecnica",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "preparar",
    ],
    [
      "garantia da proposta sem marcar",
      "garantia",
      {},
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "preparar",
    ],
    [
      "garantia da proposta marcada como pronta",
      "garantia",
      { garantia: { tem: true, validade: null } },
      {},
      EMPRESA_ATIVA,
      PRAZO,
      "tenho",
    ],
    [
      "certidão consultada regular válida até o prazo",
      "certidao_fgts",
      {},
      { certidao_fgts: certidao() },
      EMPRESA_ATIVA,
      PRAZO,
      "conferido",
    ],
    [
      "certidão consultada positiva com efeito de negativa",
      "certidao_fgts",
      {},
      { certidao_fgts: certidao({ tipo: "positiva_com_efeito_de_negativa" }) },
      EMPRESA_ATIVA,
      PRAZO,
      "conferido",
    ],
    [
      "certidão consultada regular vencendo antes do prazo",
      "certidao_fgts",
      {},
      { certidao_fgts: certidao({ validade: "2026-12-01" }) },
      EMPRESA_ATIVA,
      PRAZO,
      "vencido",
    ],
    [
      "certidão consultada irregular prevalece sobre marcação manual",
      "certidao_fgts",
      { certidao_fgts: { tem: true, validade: null } },
      {
        certidao_fgts: certidao({
          situacao: "irregular",
          tipo: "positiva",
          validade: null,
        }),
      },
      EMPRESA_ATIVA,
      PRAZO,
      "problema",
    ],
  ])("%s", (_, documento, marcados, certidoes, empresa, prazo, esperado) => {
    const { itens } = montar([exigencia(documento)], {
      marcados,
      certidoes,
      empresa,
      prazo,
    });

    expect(itens[0].situacao).toBe(esperado);
  });

  test("agrupa exigências do mesmo documento e separa cada 'outro' pela descrição", () => {
    const { itens } = montar(
      [
        exigencia("certidao_federal", { pagina: 3 }),
        exigencia("certidao_federal", { pagina: 9 }),
        exigencia("outro", { descricao: "Cadastro no CNES." }),
        exigencia("outro", { descricao: "Filiação à associação." }),
        { ...exigencia("balanco"), documento: undefined },
      ],
      {
        marcados: { "outro:cadastro no cnes.": { tem: true, validade: null } },
      },
    );

    const federal = itens.find((item) => item.documento === "certidao_federal");
    expect(federal.exigencias.map((e) => e.pagina)).toEqual([3, 9]);

    const cnes = itens.find((item) => item.chave === "outro:cadastro no cnes.");
    expect(cnes).toMatchObject({
      nome: "Cadastro no CNES.",
      situacao: "tenho",
    });

    const outros = itens.filter((item) => item.documento === "outro");
    expect(outros).toHaveLength(3);
  });

  test("ordena pela categoria e, dentro dela, pela ordem do catálogo", () => {
    const { itens } = montar([
      exigencia("amostra"),
      exigencia("certidao_trabalhista"),
      exigencia("contrato_social"),
      exigencia("certidao_federal"),
    ]);

    expect(itens.map((item) => item.documento)).toEqual([
      "contrato_social",
      "certidao_federal",
      "certidao_trabalhista",
      "amostra",
    ]);
  });

  test("resumo conta faltam (falta, vencido, problema), preparar (inclui garantia da proposta) e prontos", () => {
    const { resumo } = montar(
      [
        exigencia("cnpj"),
        exigencia("certidao_federal"),
        exigencia("certidao_fgts"),
        exigencia("balanco"),
        exigencia("declaracoes"),
        exigencia("garantia"),
      ],
      {
        marcados: {
          certidao_fgts: { tem: true, validade: "2026-11-30" },
          balanco: { tem: true, validade: null },
        },
      },
    );

    expect(resumo).toEqual({ total: 6, faltam: 2, preparar: 2, prontos: 2 });
  });

  test("ignora marcação com formato corrompido vindo do localStorage", () => {
    const { itens } = montar(
      [exigencia("balanco"), exigencia("certidao_fgts")],
      {
        marcados: {
          balanco: "sim",
          certidao_fgts: { tem: true, validade: "amanhã" },
        },
      },
    );

    expect(
      Object.fromEntries(itens.map((item) => [item.documento, item.situacao])),
    ).toEqual({ balanco: "falta", certidao_fgts: "tenho" });
  });

  test("detalhe de certidão positiva com efeito de negativa e de vencida traz texto claro", () => {
    const efeito = montar([exigencia("certidao_fgts")], {
      certidoes: {
        certidao_fgts: certidao({ tipo: "positiva_com_efeito_de_negativa" }),
      },
    }).itens[0];
    expect(efeito.detalhe).toMatch(/efeito de negativa.*vale para licitar/i);

    const vencida = montar([exigencia("certidao_fgts")], {
      marcados: { certidao_fgts: { tem: true, validade: "2026-12-01" } },
    }).itens[0];
    expect(vencida.detalhe).toMatch(/01\/12\/2026/);
  });
});

describe("verificar (sanções, ramo e porte ME/EPP)", () => {
  const SEM_SANCOES = { situacao: "sem_sancoes", sancoes: [] };

  function edital(campos = {}) {
    return {
      ramos: [{ id: "saude", nome: "Saúde" }],
      itens: [{ tipo_beneficio: 4 }],
      ...campos,
    };
  }

  function porId(lista) {
    return Object.fromEntries(lista.map((item) => [item.id, item]));
  }

  test("sem sanção e ramo compatível: tudo ok", () => {
    const resultado = porId(
      verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.sancoes.situacao).toBe("ok");
    expect(resultado.ramo).toMatchObject({
      situacao: "ok",
      texto: expect.stringMatching(/Saúde/),
    });
    expect(resultado.me_epp).toBeUndefined();
  });

  test("sanção ativa: problema com tipo e órgão; não conferida: avisa", () => {
    const comSancao = porId(
      verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: {
          situacao: "com_sancoes",
          sancoes: [
            {
              cadastro: "CEIS",
              tipo: "Impedimento de licitar e contratar",
              orgao: "Prefeitura de Campinas",
            },
          ],
        },
      }),
    );
    expect(comSancao.sancoes).toMatchObject({
      situacao: "problema",
      texto: expect.stringMatching(
        /Impedimento de licitar e contratar.*Prefeitura de Campinas/,
      ),
    });

    const semConferencia = porId(
      verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: { situacao: "nao_conferido", sancoes: [] },
      }),
    );
    expect(semConferencia.sancoes.situacao).toBe("nao_conferido");
  });

  test("ramo divergente gera alerta; edital sem ramo omite verificação", () => {
    const diferente = porId(
      verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital({ ramos: [{ id: "obras", nome: "Obras" }] }),
        sancoes: SEM_SANCOES,
      }),
    );
    expect(diferente.ramo.situacao).toBe("alerta");

    const semRamo = porId(
      verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital({ ramos: [] }),
        sancoes: SEM_SANCOES,
      }),
    );
    expect(semRamo.ramo).toBeUndefined();
  });

  test.each([
    [1, [{ tipo_beneficio: 3 }], "ok"],
    [3, [{ tipo_beneficio: 3 }], "ok"],
    [5, [{ tipo_beneficio: 1 }, { tipo_beneficio: 1 }], "problema"],
    [5, [{ tipo_beneficio: 1 }, { tipo_beneficio: 4 }], "alerta"],
  ])("porte %p com itens %p → %s", (porte, itens, esperado) => {
    const resultado = porId(
      verificar({
        empresa: { ...EMPRESA_ATIVA, porte_id: porte },
        edital: edital({ itens }),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.me_epp.situacao).toBe(esperado);
  });
});
