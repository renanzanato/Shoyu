import {
  cartaoParaItem,
  colunasDoFunil,
  descricaoDaEmpresa,
  editalParaCartao,
  filtros,
  foraDasNovas,
  formatarPreviaDaHome,
  indicadores,
  linhaDoDocumento,
  moverNoFunil,
  primeiroNome,
  problemaDoEnvio,
  prontidao,
  resumoDoInicio,
  proximaEtapa,
  semOsDoFunil,
  etapaAnterior,
  resumoDosPrazos,
  tirarDoFunil,
  comoEstava,
  cartaoDoDetalhe,
  cartaoDoItem,
  avisoParaTela,
  calcularValorEmDisputa,
} from "models/painel.js";

import { VERSAO_DAS_EXIGENCIAS } from "models/prontidao.js";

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
  elegibilidade: {
    status: "aberto",
    texto: "Aberto para nova proposta",
    motivo: "O PNCP informa que o recebimento de propostas vai até 25/11/2026.",
    fonte: { nome: "PNCP", link: "https://pncp.gov.br/app/editais/1" },
  },
  link_original: "https://exemplo.gov.br/edital",
  exigencias: null,
};

test("o título do cartão usa o resumo da IA quando há, sem ponto final, e corta textos longos", () => {
  expect(editalParaCartao(EDITAL, {}, AGORA).titulo).toBe(
    "Aquisição de papel A4 para as escolas municipais",
  );
  expect(
    editalParaCartao(
      { ...EDITAL, resumo: { o_que_compra: "papel A4." } },
      {},
      AGORA,
    ).titulo,
  ).toBe("Papel A4");
  expect(
    editalParaCartao({ ...EDITAL, objeto_compra: "x".repeat(200) }, {}, AGORA)
      .titulo,
  ).toBe(`X${"x".repeat(89)}…`);
});

test("formatarPreviaDaHome limita as Oportunidades ao tamanho pedido e preserva o total real", () => {
  const previa = formatarPreviaDaHome(
    {
      empresa: {
        cnpj: "12ABC34501DE35",
        razao_social: "PAPELARIA EXEMPLO LTDA",
        nome_fantasia: null,
        cnae_principal_codigo: "4761003",
        cnae_principal_descricao: "Comércio varejista de artigos de papelaria",
        situacao_cadastral_nome: "ATIVA",
        municipio_nome: "CAMPINAS",
        uf_sigla: "SP",
      },
      aviso: null,
    },
    {
      total: 5,
      editais: [
        EDITAL,
        { ...EDITAL, id: "e2", nota: 55, elegibilidade: null, link_pncp: null },
        { ...EDITAL, id: "e3", nota: 30 },
        { ...EDITAL, id: "e4", nota: 20 },
      ],
    },
    3,
  );

  expect(previa.estado).toBe("encontrou");
  expect(previa.total).toBe(5);
  expect(previa.oportunidades).toHaveLength(3);
  expect(previa.oportunidades[0]).toMatchObject({
    id: "e1",
    valor: "R$ 48 mil",
    prazo: "até 25/11",
    encaixe: { nota: 82, classe: "t-ok" },
  });
  expect(previa.oportunidades[1].elegibilidade).toMatchObject({
    status: "nao_avaliado",
    texto: "Prazo aberto no PNCP",
  });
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

describe("a Elegibilidade no cartão", () => {
  const PNCP = { nome: "PNCP", link: "https://pncp.gov.br/app/editais/1" };

  test("decisão com confirmação na origem: situação, motivo, fonte e estado na plataforma", () => {
    const cartao = editalParaCartao(
      {
        ...EDITAL,
        elegibilidade: {
          status: "aberto",
          texto: "Aberto para nova proposta",
          motivo: "No BLL, a fase é “Recepção de propostas”.",
          fonte: { nome: "BLL", link: "https://bll.org.br/1" },
          origem: {
            estado: "aceitando",
            descricao:
              "Confirmado no BLL em 21/11/2026 às 14:00: “Recepção de propostas”, recebendo propostas.",
            fonte: { nome: "BLL", link: "https://bll.org.br/1" },
            motivo: null,
          },
        },
      },
      {},
      AGORA,
    );

    expect(cartao.elegibilidade).toEqual({
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo: "No BLL, a fase é “Recepção de propostas”.",
      fonte: { nome: "BLL", link: "https://bll.org.br/1" },
      origem: {
        estado: "aceitando",
        rotulo: "Aceitando",
        descricao:
          "Confirmado no BLL em 21/11/2026 às 14:00: “Recepção de propostas”, recebendo propostas.",
        link: "https://bll.org.br/1",
      },
    });
  });

  test.each([
    ["nao_aceitando", null, "Não aceitando"],
    ["nao_confirmado", "timeout", "Não confirmado"],
    ["nao_confirmado", "sem_integracao", "Sem integração"],
  ])("origem %p (motivo %p) vira %p", (estado, motivo, rotulo) => {
    const cartao = editalParaCartao(
      {
        ...EDITAL,
        elegibilidade: {
          status: "aberto",
          texto: "Aberto para nova proposta",
          motivo: "O PNCP informa o prazo.",
          fonte: PNCP,
          origem: {
            estado,
            motivo,
            descricao: "Frase da origem.",
            fonte: null,
          },
        },
      },
      {},
      AGORA,
    );

    expect(cartao.elegibilidade.origem).toEqual({
      estado: motivo === "sem_integracao" ? "sem_integracao" : estado,
      rotulo,
      descricao: "Frase da origem.",
      link: null,
    });
  });

  test("fora do escopo das regras (null): vale o prazo do PNCP, com a origem que a API mandou", () => {
    const cartao = editalParaCartao(
      {
        ...EDITAL,
        link_pncp: PNCP.link,
        elegibilidade: null,
        confirmacao_na_origem: {
          estado: "nao_confirmado",
          motivo: "sem_integracao",
          descricao:
            "Fase na plataforma de origem não confirmada (Licitanet): o Shoyu ainda não lê a fase nesta plataforma.",
          fonte: null,
        },
      },
      {},
      AGORA,
    );

    expect(cartao.elegibilidade).toEqual({
      status: "nao_avaliado",
      texto: "Prazo aberto no PNCP",
      motivo:
        "O Shoyu ainda não confere a fase deste tipo de edital na origem: vale o que o PNCP publica.",
      fonte: PNCP,
      origem: {
        estado: "sem_integracao",
        rotulo: "Sem integração",
        descricao:
          "Fase na plataforma de origem não confirmada (Licitanet): o Shoyu ainda não lê a fase nesta plataforma.",
        link: null,
      },
    });
  });

  test("sem nada da origem, diz que não foi confirmada", () => {
    const cartao = editalParaCartao(
      { ...EDITAL, link_pncp: PNCP.link, elegibilidade: null },
      {},
      AGORA,
    );

    expect(cartao.elegibilidade.origem).toEqual({
      estado: "nao_confirmado",
      rotulo: "Não confirmado",
      descricao: "A fase na plataforma de origem ainda não foi conferida.",
      link: null,
    });
  });
});

test("fora das novas: situação, motivo, fonte e origem de cada edital, com o link da página completa", () => {
  const itens = foraDasNovas(
    [
      {
        id: "f1",
        numero_controle_pncp: "x-1",
        objeto_compra: "aquisição de dipirona.",
        resumo: null,
        nota: 80,
        elegibilidade: {
          status: "restrito_a_convocados",
          texto: "Restrito a convocados",
          motivo:
            "O prazo é para a proposta ajustada ou os documentos de quem já foi convocado, não para uma proposta nova.",
          fonte: { nome: "PNCP", link: "https://pncp.gov.br/app/editais/f1" },
          origem: {
            estado: "nao_confirmado",
            motivo: "sem_integracao",
            descricao: "Fase na plataforma de origem não confirmada.",
            fonte: null,
          },
        },
      },
    ],
    "ZZE2ETESTE0084",
  );

  expect(itens).toEqual([
    {
      id: "f1",
      titulo: "Aquisição de dipirona",
      nota: 80,
      link: "/editais/f1?cnpj=ZZE2ETESTE0084",
      elegibilidade: {
        status: "restrito_a_convocados",
        texto: "Restrito a convocados",
        motivo:
          "O prazo é para a proposta ajustada ou os documentos de quem já foi convocado, não para uma proposta nova.",
        fonte: { nome: "PNCP", link: "https://pncp.gov.br/app/editais/f1" },
        origem: {
          estado: "sem_integracao",
          rotulo: "Sem integração",
          descricao: "Fase na plataforma de origem não confirmada.",
          link: null,
        },
      },
    },
  ]);
  expect(foraDasNovas(undefined, "X")).toEqual([]);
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
});

describe("prontidao", () => {
  const ATIVA = {
    cnpj: "12345678000190",
    situacao_cadastral_nome: "ATIVA",
    pode_licitar: true,
  };

  test("documentos em dia não viram aptidão: o resto fica no checklist completo", () => {
    expect(
      prontidao({ id: "e1", pendencias: { faltam: 0, total: 3 } }, ATIVA),
    ).toEqual({
      situacao: { ok: true, texto: "Ativa na Receita Federal" },
      documentos: {
        estado: "em_dia",
        texto: "Os 3 documentos que o edital pede estão em dia.",
      },
      falta:
        "Sanções (CEIS/CNEP), porte, ramo e certidões são conferidos no checklist completo.",
      link: "/editais/e1?cnpj=12345678000190",
    });
  });

  test("com documentos faltando e empresa que não pode licitar", () => {
    const resultado = prontidao(
      { id: "e1", pendencias: { faltam: 2, total: 3 } },
      { ...ATIVA, situacao_cadastral_nome: "BAIXADA", pode_licitar: false },
    );

    expect(resultado.situacao).toEqual({
      ok: false,
      texto: "Baixada na Receita Federal",
    });
    expect(resultado.documentos).toEqual({
      estado: "faltando",
      texto: "Faltam 2 de 3 documentos que o edital pede.",
    });
  });

  test("sem a informação de que pode licitar, não marca como em ordem (igual ao aviso do servidor)", () => {
    expect(
      prontidao(
        { id: "e1", pendencias: null },
        { ...ATIVA, pode_licitar: null },
      ).situacao.ok,
    ).toBe(false);
  });

  test("exigências ainda não lidas", () => {
    expect(prontidao({ id: "e1", pendencias: null }, ATIVA).documentos).toEqual(
      {
        estado: "nao_lidos",
        texto: "O Shoyu ainda não leu os documentos que este edital pede.",
      },
    );
  });
});

describe("indicadores", () => {
  const cartoes = [
    editalParaCartao(EDITAL, {}, AGORA),
    editalParaCartao(
      { ...EDITAL, id: "e2", nota: 30, data_encerramento_proposta: null },
      {},
      AGORA,
    ),
  ];

  test("com a lista inteira carregada, as contagens valem para todas as oportunidades", () => {
    expect(
      indicadores(cartoes, { total: 2, pagina: 1, totalPaginas: 1 }),
    ).toEqual({ total: 2, combina: 1, prazo: 1, sobre: null });
  });

  test("com só parte carregada, as contagens dizem sobre quantos editais são", () => {
    expect(
      indicadores(cartoes, { total: 45, pagina: 1, totalPaginas: 2 }),
    ).toEqual({
      total: 45,
      combina: 1,
      prazo: 1,
      sobre: "entre os 2 editais carregados",
    });
  });
});

describe("avisos", () => {
  const aviso = {
    id: "a1",
    tipo: "resultado",
    edital_id: "e1",
    objeto_compra: "Locação de banheiros químicos",
    orgao_razao_social: "Prefeitura",
    resultado: "ganhou",
    fonte: "https://pncp.gov.br/app/editais/00000000000191/2026/1",
    movido: true,
    criado_em: "2026-11-30T13:05:00Z",
    lido: false,
  };

  test("o resultado que o Shoyu levou ao Funil", () => {
    expect(avisoParaTela(aviso)).toEqual({
      id: "a1",
      lido: false,
      titulo: "A sua empresa ganhou",
      edital: "Locação de banheiros químicos · Prefeitura",
      detalhe:
        "Saiu no PNCP. O Shoyu moveu o edital para Resultado no seu Funil.",
      link: aviso.fonte,
      textoDoLink: "Ver a fonte",
      fora: true,
      quando: "30/11 às 10:05",
    });
  });

  // Issue #98: a Sessão na plataforma parou ou precisa da pessoa.
  test("a sessão que parou leva para a aba Acesso, na mesma aba", () => {
    expect(
      avisoParaTela({
        id: "a2",
        tipo: "sessao",
        estado: "parou",
        motivo:
          "O Shoyu encontrou uma tela que não conhece e parou, sem adivinhar.",
        criado_em: "2026-11-30T13:05:00Z",
        lido: false,
      }),
    ).toEqual({
      id: "a2",
      lido: false,
      titulo: "O Shoyu parou no Compras.gov.br",
      detalhe:
        "O Shoyu encontrou uma tela que não conhece e parou, sem adivinhar. Ele não repete nada sozinho: veja na aba Acesso.",
      edital: "Acesso à plataforma",
      link: "/app#acesso",
      textoDoLink: "Abrir o acesso",
      fora: false,
      quando: "30/11 às 10:05",
    });
  });

  test("o captcha pede a pessoa na tela ao vivo", () => {
    const tela = avisoParaTela({
      id: "a3",
      tipo: "sessao",
      estado: "aguardando_pessoa",
      motivo: "O gov.br mostrou o desafio anti-robô.",
      criado_em: "2026-11-30T13:05:00Z",
      lido: true,
    });

    expect(tela.titulo).toBe("O Shoyu precisa de você no Compras.gov.br");
    expect(tela.detalhe).toMatch(/tela ao vivo/);
  });

  test("o código pedido de novo diz o que mandar", () => {
    const tela = avisoParaTela({
      id: "a4",
      tipo: "sessao",
      estado: "aguardando_codigo",
      motivo: null,
      criado_em: "2026-11-30T13:05:00Z",
      lido: false,
    });

    expect(tela.titulo).toBe("O gov.br pediu o código do app gov.br");
    expect(tela.detalhe).toMatch(/código que aparece no app/);
  });

  test("o resultado de um edital que a pessoa já tinha posto em Resultado", () => {
    const tela = avisoParaTela({
      ...aviso,
      resultado: "perdeu",
      movido: false,
    });

    expect(tela.titulo).toBe("A sua empresa perdeu");
    expect(tela.detalhe).toBe(
      "Saiu no PNCP. O edital já estava em Resultado no seu Funil e agora tem a marcação e a fonte.",
    );
  });
});

describe("calcularValorEmDisputa", () => {
  const etapas = [
    { id: "analisando", nome: "Analisando" },
    { id: "documentos", nome: "Documentos" },
    { id: "resultado", nome: "Resultado" },
  ];

  function item(parcial) {
    return {
      edital_id: "e",
      etapa: "analisando",
      valor_total_estimado: 1000,
      ...parcial,
    };
  }

  test("soma o que está em disputa, por etapa, e deixa de fora perdido, sigiloso e sem valor", () => {
    const valorEmDisputa = calcularValorEmDisputa({
      etapas,
      itens: [
        item({ edital_id: "a", valor_total_estimado: 10000 }),
        item({ edital_id: "b", valor_total_estimado: "2500.50" }),
        item({ edital_id: "c", etapa: "documentos", valor_total_estimado: 0 }),
        item({
          edital_id: "d",
          etapa: "documentos",
          valor_total_estimado: null,
        }),
        item({
          edital_id: "e",
          etapa: "resultado",
          valor_total_estimado: 4000,
          resultado: "ganhou",
        }),
        item({
          edital_id: "f",
          etapa: "resultado",
          valor_total_estimado: 999,
          resultado: "perdeu",
        }),
        // Divergência: o PNCP já disse que perdeu, mesmo fora de Resultado.
        item({
          edital_id: "g",
          etapa: "analisando",
          valor_total_estimado: 50,
          resultado: "perdeu",
        }),
        item({ edital_id: "h", valor_total_estimado: "0.00" }),
        item({ edital_id: "i", valor_total_estimado: "abc" }),
        item({ edital_id: "j", valor_total_estimado: 0.1 }),
        item({ edital_id: "k", valor_total_estimado: 0.2 }),
      ],
      // Descartado não está em itens: o valor dele não entra na soma.
      descartados: [
        item({
          edital_id: "z",
          etapa: "descartado",
          valor_total_estimado: 80000,
        }),
      ],
    });

    expect(valorEmDisputa.valor).toBe(16500.8);
    expect(valorEmDisputa.texto.replace(/\s/g, " ")).toBe("R$ 16.500,80");
    expect(valorEmDisputa.semValor).toBe(4);
    expect(valorEmDisputa.perdidos).toBe(2);
    expect(valorEmDisputa.porEtapa.analisando.valor).toBe(12500.8);
    expect(valorEmDisputa.porEtapa.analisando.texto.replace(/\s/g, " ")).toBe(
      "R$ 12.500,80",
    );
    expect(valorEmDisputa.porEtapa.documentos).toEqual({
      valor: 0,
      texto: "sem valor",
    });
    expect(valorEmDisputa.porEtapa.resultado.valor).toBe(4000);
    expect(valorEmDisputa.porEtapa.resultado.texto.replace(/\s/g, " ")).toBe(
      "R$ 4.000,00",
    );
    expect(valorEmDisputa.notas).toEqual([
      "4 editais ficaram sem valor (não informado ou sigiloso)",
      "2 perdidos ficaram de fora",
    ]);
    expect(valorEmDisputa.ganho.valor).toBe(4000);
    expect(valorEmDisputa.ganho.ganhos).toBe(1);
    expect(valorEmDisputa.ganho.semValor).toBe(0);
    expect(
      valorEmDisputa.ganho.notas.map((nota) => nota.replace(/\s/g, " ")),
    ).toEqual(["R$ 4.000,00 em 1 edital ganho, dentro do total"]);
  });

  test("funil vazio soma zero e não inventa nota", () => {
    const valorEmDisputa = calcularValorEmDisputa({
      etapas,
      itens: [],
      descartados: [],
    });

    expect(valorEmDisputa.valor).toBe(0);
    expect(valorEmDisputa.texto.replace(/\s/g, " ")).toBe("R$ 0,00");
    expect(valorEmDisputa.semValor).toBe(0);
    expect(valorEmDisputa.perdidos).toBe(0);
    expect(valorEmDisputa.notas).toEqual([]);
    expect(valorEmDisputa.porEtapa.analisando.texto).toBeNull();
  });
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
      semOsDoFunil(cartoes, {
        itens: [item],
        descartados: [{ ...item, edital_id: "e3", etapa: "descartado" }],
      }),
    ).toEqual([{ id: "e2" }]);
  });

  test("colunas e próxima etapa", () => {
    const colunas = colunasDoFunil(etapas, [item], AGORA);

    expect(colunas.analisando).toEqual([
      {
        id: "e1",
        etapa: "analisando",
        titulo: "Papel · Prefeitura",
        resumo: "R$ 22 mil · até 30/11 · faltam 9 dias",
        dias: 9,
        pedeAtencao: false,
        movidoPor: { texto: "Movido por você", fonte: null },
        resultado: null,
      },
    ]);
    expect(colunas.documentos).toEqual([]);
    expect(proximaEtapa(etapas, "analisando")).toEqual(etapas[1]);
    expect(proximaEtapa(etapas, "documentos")).toBeNull();
  });

  test("o cartão diz quem moveu e, se foi o Shoyu, a fonte; o resultado vem com a fonte", () => {
    const fonte = "https://pncp.gov.br/app/editais/00000000000191/2026/1";
    const [cartao] = colunasDoFunil(
      [{ id: "resultado", nome: "Resultado" }],
      [
        {
          ...item,
          etapa: "resultado",
          movido_por: "shoyu",
          fonte,
          resultado: "perdeu",
          resultado_fonte: fonte,
        },
      ],
    ).resultado;

    expect(cartao.movidoPor).toEqual({ texto: "Movido pelo Shoyu", fonte });
    expect(cartao.resultado).toEqual({
      texto: "Perdeu",
      fonte,
      divergente: false,
    });
  });

  test("resultado do Shoyu com o edital em outra etapa: divergência, para a pessoa decidir", () => {
    const fonte = "https://pncp.gov.br/app/editais/00000000000191/2026/1";
    const [cartao] = colunasDoFunil(
      [{ id: "habilitacao", nome: "Habilitação" }],
      [
        {
          ...item,
          etapa: "habilitacao",
          movido_por: "pessoa",
          fonte: null,
          resultado: "ganhou",
          resultado_fonte: fonte,
        },
      ],
    ).habilitacao;

    expect(cartao.movidoPor).toEqual({
      texto: "Movido por você",
      fonte: null,
    });
    expect(cartao.resultado).toEqual({
      texto: "Ganhou",
      fonte,
      divergente: true,
    });
  });

  test("mover troca de etapa e descartar leva o item para os descartados", () => {
    const funil = { etapas, itens: [item], descartados: [] };

    const avancado = moverNoFunil(funil, { ...item, etapa: "documentos" });
    expect(avancado.itens).toEqual([{ ...item, etapa: "documentos" }]);

    const descartado = moverNoFunil(funil, { ...item, etapa: "descartado" });
    expect(descartado.itens).toEqual([]);
    expect(descartado.descartados).toEqual([{ ...item, etapa: "descartado" }]);
  });

  test("remover do funil ou restaurar um descartado devolve o edital à lista", () => {
    const descartado = { ...item, edital_id: "e2", etapa: "descartado" };
    const funil = { etapas, itens: [item], descartados: [descartado] };
    const cartoes = [{ id: "e1" }, { id: "e2" }, { id: "e3" }];

    const removido = tirarDoFunil(funil, "e1");
    expect(removido.itens).toEqual([]);
    expect(removido.descartados).toEqual([descartado]);
    expect(semOsDoFunil(cartoes, removido)).toEqual([
      { id: "e1" },
      { id: "e3" },
    ]);

    const restaurado = tirarDoFunil(funil, "e2");
    expect(restaurado.itens).toEqual([item]);
    expect(restaurado.descartados).toEqual([]);
    expect(semOsDoFunil(cartoes, restaurado)).toEqual([
      { id: "e2" },
      { id: "e3" },
    ]);
  });

  test("se a gravação falha, só aquele edital volta como estava", () => {
    const outro = { ...item, edital_id: "e2", etapa: "documentos" };
    const descartado = { ...item, edital_id: "e3", etapa: "descartado" };
    const antes = { etapas, itens: [item, outro], descartados: [descartado] };

    // Enquanto e1 avançava (e falhou), e2 foi removido e gravou.
    const depois = tirarDoFunil(
      moverNoFunil(antes, { ...item, etapa: "documentos" }),
      "e2",
    );
    const revertido = comoEstava(depois, antes, "e1");
    expect(revertido.itens).toEqual([item]);
    expect(revertido.descartados).toEqual([descartado]);

    // O restaurado volta para os descartados; o que não estava, sai.
    expect(
      comoEstava(tirarDoFunil(antes, "e3"), antes, "e3").descartados,
    ).toEqual([descartado]);
    const novo = moverNoFunil(antes, { ...item, edital_id: "e9" });
    expect(comoEstava(novo, antes, "e9")).toEqual(antes);
  });

  test("voltar: a etapa anterior, ou null na primeira", () => {
    expect(etapaAnterior(etapas, "documentos")).toEqual(etapas[0]);
    expect(etapaAnterior(etapas, "analisando")).toBeNull();
  });

  test("a coluna põe o prazo mais curto primeiro e marca o que pede a pessoa", () => {
    const longe = {
      ...item,
      edital_id: "longe",
      data_encerramento_proposta: "2026-12-20T10:00:00-03:00",
    };
    const perto = {
      ...item,
      edital_id: "perto",
      data_encerramento_proposta: "2026-11-24T10:00:00-03:00",
    };
    const semPrazo = {
      ...item,
      edital_id: "sem",
      data_encerramento_proposta: null,
    };
    const vencido = {
      ...item,
      edital_id: "vencido",
      etapa: "documentos",
      data_encerramento_proposta: "2026-11-20T10:00:00-03:00",
    };

    const colunas = colunasDoFunil(
      etapas,
      [longe, semPrazo, perto, vencido],
      AGORA,
    );

    expect(colunas.analisando.map(({ id }) => id)).toEqual([
      "perto",
      "longe",
      "sem",
    ]);
    expect(colunas.analisando[0]).toMatchObject({
      dias: 3,
      pedeAtencao: true,
      resumo: expect.stringContaining("faltam 3 dias"),
    });
    expect(colunas.analisando[1].pedeAtencao).toBe(false);
    expect(colunas.documentos[0]).toMatchObject({
      dias: -1,
      pedeAtencao: true,
      resumo: expect.stringContaining("prazo encerrado"),
    });
  });

  test("o resumo dos prazos ignora perdido, resultado e prazo folgado", () => {
    const itens = [
      {
        ...item,
        edital_id: "a",
        data_encerramento_proposta: "2026-11-24T10:00:00-03:00",
      },
      {
        ...item,
        edital_id: "b",
        etapa: "documentos",
        data_encerramento_proposta: "2026-11-18T10:00:00-03:00",
      },
      {
        ...item,
        edital_id: "c",
        data_encerramento_proposta: "2026-12-20T10:00:00-03:00",
      },
      {
        ...item,
        edital_id: "d",
        resultado: "perdeu",
        data_encerramento_proposta: "2026-11-22T10:00:00-03:00",
      },
      {
        ...item,
        edital_id: "e",
        etapa: "disputa",
        data_encerramento_proposta: "2026-11-22T10:00:00-03:00",
      },
    ];

    expect(resumoDosPrazos(itens, AGORA)).toBe(
      "1 edital fecha em até 7 dias · 1 edital já passou do prazo da proposta",
    );
  });

  test("o detalhe de um edital fora da página carregada vira cartão", () => {
    const detalhe = {
      ...EDITAL,
      link_original: "https://compras.exemplo/1",
      link_pncp: "https://pncp.gov.br/app/editais/1",
      elegibilidade: {
        status: "aberto",
        texto: "Aberto para proposta",
        motivo: "Prazo e fase conferidos.",
        fonte: { nome: "PNCP", link: "https://pncp.gov.br/app/editais/1" },
      },
      fase_na_origem: {
        estado: "aceitando",
        descricao: "A plataforma recebe propostas agora.",
        fonte: { link: "https://bll.exemplo/1" },
      },
    };

    const cartao = cartaoDoDetalhe(detalhe, {}, AGORA);

    expect(cartao).toMatchObject({
      id: "e1",
      orgao: "Prefeitura de Campinas",
      linkOriginal: "https://compras.exemplo/1",
      // O encaixe só é calculado na lista de oportunidades.
      nota: null,
      carregando: false,
    });
    expect(cartao.elegibilidade).toMatchObject({
      status: "aberto",
      texto: "Aberto para proposta",
      origem: { estado: "aceitando", link: "https://bll.exemplo/1" },
    });
  });

  test("no detalhe, as exigências guardadas contam como na lista de Oportunidades", () => {
    const guardadas = (versao) => ({
      situacao: "lidas",
      versao,
      exigencias: [
        {
          categoria: "fiscal",
          documento: "cnpj",
          descricao: "Inscrição no CNPJ.",
          trecho: "prova de inscrição no CNPJ",
          pagina: 2,
        },
        {
          categoria: "economica",
          documento: "balanco",
          descricao: "Balanço patrimonial.",
          trecho: "Balanço patrimonial do último exercício",
          pagina: 3,
        },
      ],
    });
    const daEmpresa = {
      empresa: { cnpj: "12345678000190", situacao_cadastral_nome: "ATIVA" },
    };

    expect(
      cartaoDoDetalhe(
        { ...EDITAL, exigencias: guardadas(VERSAO_DAS_EXIGENCIAS) },
        daEmpresa,
        AGORA,
      ).pendencias,
      // A empresa ainda não tem nenhum dos dois.
    ).toEqual({ faltam: 2, total: 2 });
    // Lidas numa versão antiga: a lista também não conta.
    expect(
      cartaoDoDetalhe(
        { ...EDITAL, exigencias: guardadas(VERSAO_DAS_EXIGENCIAS - 1) },
        daEmpresa,
        AGORA,
      ).pendencias,
    ).toBeNull();
  });

  test("enquanto o detalhe carrega, o cartão sai do item do funil", () => {
    expect(cartaoDoItem(item, AGORA)).toMatchObject({
      id: "e1",
      titulo: "Papel",
      orgao: "Prefeitura",
      valorCompleto: "R$\u00a022.000,00",
      nota: null,
      carregando: true,
    });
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
    validadeIso: "2026-12-02",
    situacao: "vence_em_breve",
    classe: "t-y",
    comoObter: "https://receita",
    precisaAcao: true,
    temValidade: true,
    conferida: true,
    nomeDoArquivo: null,
    validadeEnviada: null,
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

test("linhaDoDocumento traz o arquivo enviado e a validade dele, para Trocar", () => {
  expect(
    linhaDoDocumento({
      tipo: "certidao_federal",
      nome: "Certidão federal",
      temValidade: true,
      enviado: { nomeArquivo: "cnd.pdf", validade: "2027-03-31" },
      consultada: null,
      situacao: "valida",
    }),
  ).toMatchObject({
    validade: "31/03/2027",
    nomeDoArquivo: "cnd.pdf",
    validadeEnviada: "2027-03-31",
    conferida: false,
  });
});

describe("problemaDoEnvio", () => {
  const PDF = { name: "cnd.pdf", size: 1024 };
  const COM_VALIDADE = { temValidade: true };
  const SEM_VALIDADE = { temValidade: false };

  test("sem arquivo: pede o PDF", () => {
    expect(problemaDoEnvio(COM_VALIDADE, { arquivo: null })).toBe(
      "Escolha o arquivo PDF.",
    );
  });

  test("acima de 5 MB: recusa; 5 MB cravados passam", () => {
    expect(
      problemaDoEnvio(SEM_VALIDADE, {
        arquivo: { ...PDF, size: 5 * 1024 * 1024 + 1 },
      }),
    ).toBe("O arquivo pode ter até 5 MB.");
    expect(
      problemaDoEnvio(SEM_VALIDADE, {
        arquivo: { ...PDF, size: 5 * 1024 * 1024 },
      }),
    ).toBeNull();
  });

  test("documento que vence: exige a validade; o que não vence, não", () => {
    expect(problemaDoEnvio(COM_VALIDADE, { arquivo: PDF, validade: "" })).toBe(
      "Informe a validade do documento.",
    );
    expect(
      problemaDoEnvio(COM_VALIDADE, { arquivo: PDF, validade: "2027-03-31" }),
    ).toBeNull();
    expect(problemaDoEnvio(SEM_VALIDADE, { arquivo: PDF })).toBeNull();
  });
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
      descartados: [{ edital_id: "d", etapa: "descartado" }],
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
        valor: "R$\u00a00,00",
        detalhe:
          "2 em Analisando · 1 em Proposta enviada · 1 descartado · 3 editais ficaram sem valor (não informado ou sigiloso)",
        acao: "Abrir o funil",
        destaque: true,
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

  test("o contador do funil destaca o valor em disputa", () => {
    const { contadores } = resumoDoInicio({
      ...PRONTO,
      funil: {
        etapas: ETAPAS,
        itens: [
          {
            edital_id: "a",
            etapa: "analisando",
            valor_total_estimado: 10000,
          },
          {
            edital_id: "b",
            etapa: "proposta_enviada",
            valor_total_estimado: "2500.50",
          },
          {
            edital_id: "c",
            etapa: "resultado",
            valor_total_estimado: 4000,
            resultado: "ganhou",
          },
        ],
        descartados: [],
      },
    });

    expect(contadores[1]).toMatchObject({
      valor: "R$\u00a016.500,50",
      detalhe:
        "1 em Analisando · 1 em Proposta enviada · 1 em Resultado · R$\u00a04.000,00 em 1 edital ganho, dentro do total",
      destaque: true,
    });
  });

  test("o contador do funil avisa o prazo que vem aí", () => {
    const { contadores } = resumoDoInicio({
      ...PRONTO,
      funil: {
        etapas: ETAPAS,
        itens: [
          {
            edital_id: "a",
            etapa: "analisando",
            valor_total_estimado: 1000,
            data_encerramento_proposta: "2026-11-24T10:00:00-03:00",
          },
        ],
        descartados: [],
      },
    });

    expect(contadores[1].detalhe).toBe(
      "1 em Analisando · 1 edital fecha em até 7 dias",
    );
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
