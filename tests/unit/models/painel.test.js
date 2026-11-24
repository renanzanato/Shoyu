import {
  cartaoParaItem,
  colunasDoFunil,
  descricaoDaEmpresa,
  diasAte,
  editalParaCartao,
  filtros,
  indicadores,
  linhaDoDocumento,
  moverNoFunil,
  primeiroNome,
  resumoDoInicio,
  proximaEtapa,
  semOsDoFunil,
  tituloDoEdital,
  valorCurto,
} from "models/painel.js";

const AGORA = new Date("2026-11-21T15:00:00-03:00");

const EDITAL = {
  id: "e1",
  objeto_compra: "aquisição de papel A4 para as escolas municipais.",
  resumo: null,
  orgao_razao_social: "Prefeitura de Campinas",
  modalidade_nome: "Pregão - Eletrônico",
  unidade_municipio_nome: "Campinas",
  unidade_uf_sigla: "SP",
  valor_total_estimado: 48000,
  data_encerramento_proposta: "2026-11-25T10:00:00-03:00",
  nota: 82,
  detalhamento: { ramo: 40 },
  motivos: [
    { tipo: "ramo", descricao: "Ramo: papelaria" },
    { tipo: "localizacao", descricao: "Edital na sua cidade (Campinas/SP)" },
  ],
  elegibilidade: { status: "aberto" },
  link_original: "https://exemplo.gov.br/edital",
  exigencias: null,
};

describe("valorCurto", () => {
  test.each([
    [48000, "R$ 48 mil"],
    [1_250_000, "R$ 1,3 mi"],
    [950, "R$ 950"],
    [null, "valor não informado"],
  ])("%p vira %p", (valor, esperado) => {
    expect(valorCurto(valor)).toBe(esperado);
  });
});

test("diasAte conta os dias de calendário em Brasília", () => {
  expect(diasAte("2026-11-25T10:00:00-03:00", AGORA)).toBe(4);
  expect(diasAte("2026-11-21T23:00:00-03:00", AGORA)).toBe(0);
  expect(diasAte(null, AGORA)).toBeNull();
});

test("o título usa o resumo da IA quando há, sem o ponto final", () => {
  expect(tituloDoEdital(EDITAL)).toBe(
    "Aquisição de papel A4 para as escolas municipais",
  );
  expect(
    tituloDoEdital({ ...EDITAL, resumo: { o_que_compra: "papel A4." } }),
  ).toBe("Papel A4");
  expect(tituloDoEdital({ objeto_compra: "x".repeat(200) }, 10)).toBe(
    "Xxxxxxxxxx…",
  );
});

test("editalParaCartao monta o cartão com os dados reais", () => {
  const cartao = editalParaCartao(EDITAL, {}, AGORA);

  expect(cartao).toMatchObject({
    id: "e1",
    orgao: "Prefeitura de Campinas",
    modalidade: "Pregão - Eletrônico",
    local: "Campinas/SP",
    valor: "R$ 48 mil",
    prazo: "25/11",
    dias: 4,
    nota: 82,
    perto: true,
    linkOriginal: "https://exemplo.gov.br/edital",
    pendencias: null,
    resumoDaIa: false,
  });
});

test("filtros e indicadores", () => {
  const cartoes = [
    editalParaCartao(EDITAL, {}, AGORA),
    editalParaCartao(
      {
        ...EDITAL,
        id: "e2",
        nota: 30,
        motivos: [],
        data_encerramento_proposta: "2026-12-20T10:00:00-03:00",
      },
      {},
      AGORA,
    ),
  ];

  expect(cartoes.filter(filtros.combina.aceita).map(({ id }) => id)).toEqual([
    "e1",
  ]);
  expect(cartoes.filter(filtros.prazo.aceita).map(({ id }) => id)).toEqual([
    "e1",
  ]);
  expect(cartoes.filter(filtros.perto.aceita).map(({ id }) => id)).toEqual([
    "e1",
  ]);
  expect(indicadores(cartoes)).toEqual({ total: 2, combina: 1, prazo: 1 });
});

describe("funil", () => {
  const etapas = [
    { id: "analisando", nome: "Analisando" },
    { id: "documentos", nome: "Documentos" },
  ];
  const item = {
    edital_id: "e1",
    etapa: "analisando",
    objeto_compra: "papel",
    orgao_razao_social: "Prefeitura",
    valor_total_estimado: 22000,
    data_encerramento_proposta: "2026-11-30T10:00:00-03:00",
  };

  test("a lista some com o que está no funil ou foi descartado", () => {
    const cartoes = [{ id: "e1" }, { id: "e2" }, { id: "e3" }];

    expect(
      semOsDoFunil(cartoes, { itens: [item], descartados: ["e3"] }),
    ).toEqual([{ id: "e2" }]);
  });

  test("colunas e próxima etapa", () => {
    const colunas = colunasDoFunil(etapas, [item]);

    expect(colunas.analisando).toEqual([
      {
        id: "e1",
        etapa: "analisando",
        titulo: "Papel · Prefeitura",
        resumo: "R$ 22 mil · até 30/11",
      },
    ]);
    expect(colunas.documentos).toEqual([]);
    expect(proximaEtapa(etapas, "analisando")).toEqual(etapas[1]);
    expect(proximaEtapa(etapas, "documentos")).toBeNull();
  });

  test("mover troca de etapa e descartar tira dos itens", () => {
    const funil = { etapas, itens: [item], descartados: [] };

    const avancado = moverNoFunil(funil, { ...item, etapa: "documentos" });
    expect(avancado.itens).toEqual([{ ...item, etapa: "documentos" }]);

    const descartado = moverNoFunil(funil, { ...item, etapa: "descartado" });
    expect(descartado.itens).toEqual([]);
    expect(descartado.descartados).toEqual(["e1"]);
  });

  test("cartaoParaItem leva os dados do edital", () => {
    const cartao = editalParaCartao(EDITAL, {}, AGORA);

    expect(cartaoParaItem(cartao, EDITAL, "analisando")).toMatchObject({
      edital_id: "e1",
      etapa: "analisando",
      orgao_razao_social: "Prefeitura de Campinas",
      valor_total_estimado: 48000,
    });
  });
});

test("linhaDoDocumento usa a validade enviada ou a consultada", () => {
  expect(
    linhaDoDocumento({
      tipo: "certidao_federal",
      nome: "Certidão federal",
      temValidade: true,
      consultada: { validade: "2026-12-02" },
      situacao: "vence_em_breve",
      comoObter: "https://receita",
    }),
  ).toEqual({
    tipo: "certidao_federal",
    nome: "Certidão federal",
    validade: "02/12/2026",
    situacao: "vence_em_breve",
    classe: "t-y",
    comoObter: "https://receita",
    precisaAcao: true,
  });

  expect(
    linhaDoDocumento({
      tipo: "balanco",
      nome: "Balanço",
      temValidade: false,
      enviado: {},
      situacao: "valida",
    }),
  ).toMatchObject({ validade: "não vence", precisaAcao: false });
});

test("primeiro nome e descrição da empresa", () => {
  expect(primeiroNome({ nome: "Maria Souza" })).toBe("Maria");
  expect(primeiroNome({ email: "joao@empresa.com.br" })).toBe("joao");
  expect(primeiroNome(null)).toBe("");

  expect(
    descricaoDaEmpresa({
      cnae_principal_codigo: "4761003",
      cnae_principal_descricao: "Comércio varejista de artigos de papelaria",
      situacao_cadastral_nome: "ATIVA",
      municipio_nome: "Campinas",
      uf_sigla: "SP",
    }),
  ).toBe(
    "CNAE 4761-0/03 · comércio varejista de artigos de papelaria · Ativa · Campinas/SP",
  );
});

describe("resumoDoInicio", () => {
  const EMPRESA = {
    cnpj: "26546841000192",
    razao_social: "PAPELARIA EXEMPLO LTDA",
    nome_fantasia: "Papelaria Exemplo",
    cnae_principal_codigo: "4761003",
    cnae_principal_descricao: "Comércio varejista de artigos de papelaria",
    situacao_cadastral_nome: "ATIVA",
    municipio_nome: "Campinas",
    uf_sigla: "SP",
    pode_licitar: true,
  };

  const ETAPAS = [
    { id: "analisando", nome: "Analisando" },
    { id: "documentos", nome: "Documentos" },
    { id: "proposta_enviada", nome: "Proposta enviada" },
    { id: "resultado", nome: "Resultado" },
  ];

  const PRONTO = {
    empresa: EMPRESA,
    aviso: null,
    editais: { estado: "pronto", total: 42 },
    funil: {
      etapas: ETAPAS,
      itens: [
        { edital_id: "a", etapa: "analisando" },
        { edital_id: "b", etapa: "analisando" },
        { edital_id: "c", etapa: "proposta_enviada" },
      ],
      descartados: ["d"],
    },
    documentos: [
      { tipo: "x", situacao: "valida", precisaAcao: false },
      { tipo: "y", situacao: "vencida", precisaAcao: true },
      { tipo: "z", situacao: "faltando", precisaAcao: true },
      { tipo: "w", situacao: "faltando", precisaAcao: true },
    ],
    certidoes: { certidoes: {}, consultando: false, falhas: {}, erro: null },
    hoje: AGORA,
  };

  test("a empresa: nome, descrição e situação cadastral sem alerta", () => {
    const { empresa } = resumoDoInicio(PRONTO);

    expect(empresa).toEqual({
      nome: "Papelaria Exemplo",
      descricao:
        "CNAE 4761-0/03 · comércio varejista de artigos de papelaria · Ativa · Campinas/SP",
      situacao: "Ativa na Receita Federal",
      podeLicitar: true,
      alertas: [],
    });
  });

  test("empresa que não pode licitar: o aviso da situação vira alerta", () => {
    const { empresa } = resumoDoInicio({
      ...PRONTO,
      empresa: {
        ...EMPRESA,
        situacao_cadastral_nome: "BAIXADA",
        pode_licitar: false,
      },
      aviso:
        "A empresa está BAIXADA na Receita Federal e não pode participar de licitações.",
    });

    expect(empresa.situacao).toBe("Baixada na Receita Federal");
    expect(empresa.podeLicitar).toBe(false);
    expect(empresa.alertas).toEqual([
      "A empresa está BAIXADA na Receita Federal e não pode participar de licitações.",
    ]);
  });

  test("os contadores levam para cada aba", () => {
    const { contadores } = resumoDoInicio(PRONTO);

    expect(contadores).toEqual([
      {
        aba: "oportunidades",
        titulo: "Oportunidades",
        valor: 42,
        detalhe: "editais abertos para a sua empresa",
        acao: "Ver oportunidades",
      },
      {
        aba: "funil",
        titulo: "Funil",
        valor: 3,
        detalhe: "2 em Analisando · 1 em Proposta enviada · 1 descartado",
        acao: "Abrir o funil",
      },
      {
        aba: "documentos",
        titulo: "Documentos",
        valor: 3,
        detalhe: "1 vencido · 2 faltando",
        acao: "Ver documentos",
      },
    ]);
  });

  test("ainda carregando: os contadores ficam sem número", () => {
    const { contadores } = resumoDoInicio({
      ...PRONTO,
      editais: { estado: "carregando", total: 0 },
      documentos: null,
    });

    expect(contadores[0]).toMatchObject({
      valor: null,
      detalhe: "carregando…",
    });
    expect(contadores[2]).toMatchObject({
      valor: null,
      detalhe: "carregando…",
    });
  });

  test("sem nada pendente: diz que está em dia", () => {
    const { contadores } = resumoDoInicio({
      ...PRONTO,
      editais: { estado: "erro", total: 0 },
      funil: { etapas: ETAPAS, itens: [], descartados: [] },
      documentos: [{ tipo: "x", situacao: "valida", precisaAcao: false }],
    });

    expect(contadores[0]).toMatchObject({
      valor: null,
      detalhe: "não deu para carregar agora",
    });
    expect(contadores[1]).toMatchObject({
      valor: 0,
      detalhe: "nenhum edital no funil ainda",
    });
    expect(contadores[2]).toMatchObject({
      valor: 0,
      detalhe: "todos em dia",
    });
  });

  describe("certidões automáticas", () => {
    const comCertidoes = (certidoes) =>
      resumoDoInicio({ ...PRONTO, certidoes }).certidoes;

    test("as três, com a situação de cada uma", () => {
      const resumo = comCertidoes({
        consultando: false,
        erro: null,
        falhas: {
          certidao_trabalhista: "A consulta falhou. Tente mais tarde.",
        },
        certidoes: {
          certidao_federal: {
            situacao: "regular",
            validade: "2026-12-10",
            comprovante: "https://comprovante/federal",
          },
          certidao_fgts: { situacao: "irregular", validade: null },
        },
      });

      expect(resumo).toEqual({
        consultando: false,
        erro: null,
        itens: [
          {
            documento: "certidao_federal",
            nome: "Certidão federal (Receita Federal e PGFN)",
            estado: "regular",
            texto: "Regular, vale até 10/12/2026",
            comprovante: "https://comprovante/federal",
          },
          {
            documento: "certidao_fgts",
            nome: "Certificado de regularidade do FGTS (CRF)",
            estado: "pendencia",
            texto:
              "Com pendência (certidão positiva). Resolva no órgão antes de licitar.",
            comprovante: null,
          },
          {
            documento: "certidao_trabalhista",
            nome: "Certidão negativa de débitos trabalhistas (CNDT)",
            estado: "falha",
            texto: "A consulta falhou. Tente mais tarde.",
            comprovante: null,
          },
        ],
      });
    });

    test("vencida e ainda não consultada", () => {
      const { itens } = comCertidoes({
        consultando: false,
        erro: null,
        falhas: {},
        certidoes: {
          certidao_federal: { situacao: "regular", validade: "2026-11-01" },
        },
      });

      expect(itens[0]).toMatchObject({
        estado: "vencida",
        texto: "Vencida em 01/11/2026",
      });
      expect(itens[1]).toMatchObject({
        estado: "nao_consultada",
        texto: "Ainda não consultada",
      });
    });

    test("enquanto o Shoyu consulta, as que faltam aparecem como consultando", () => {
      const resumo = comCertidoes({
        consultando: true,
        erro: null,
        falhas: {},
        certidoes: {},
      });

      expect(resumo.consultando).toBe(true);
      expect(resumo.itens.map(({ estado }) => estado)).toEqual([
        "consultando",
        "consultando",
        "consultando",
      ]);
    });

    test("a consulta inteira falhou: o erro aparece", () => {
      const resumo = comCertidoes({
        consultando: false,
        erro: "A consulta automática de certidões não está disponível agora.",
        falhas: {},
        certidoes: {},
      });

      expect(resumo.erro).toBe(
        "A consulta automática de certidões não está disponível agora.",
      );
    });
  });
});
