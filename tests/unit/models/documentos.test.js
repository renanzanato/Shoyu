const documentos = require("../../../models/documentos.js");
const { CATEGORIAS } = require("../../../models/categorias-de-exigencia.js");

const EMPRESA_ATIVA = {
  pode_licitar: true,
  situacao_cadastral_nome: "ATIVA",
  porte_id: 1,
  ramos: ["saude"],
};

// O prazo da proposta: as certidões precisam valer até ele.
const PRAZO = "2026-12-10T13:00:00.000Z";
const HOJE = new Date("2026-11-18T12:00:00.000Z");

function exigencia(documento, campos = {}) {
  return {
    categoria: documentos.DOCUMENTOS[documento]?.categoria ?? "proposta",
    descricao: `Exigência de ${documento}`,
    trecho: `trecho de ${documento}`,
    pagina: 1,
    documento,
    ...campos,
  };
}

function montar(exigencias, { marcados = {}, empresa = EMPRESA_ATIVA } = {}) {
  return documentos.montarChecklist({
    exigencias,
    empresa,
    marcados,
    prazo: PRAZO,
    hoje: HOJE,
  });
}

describe("DOCUMENTOS", () => {
  test("todo documento tem nome e uma categoria das exigências", () => {
    for (const [id, documento] of Object.entries(documentos.DOCUMENTOS)) {
      expect([id, typeof documento.nome]).toEqual([id, "string"]);
      expect(Object.keys(CATEGORIAS)).toContain(documento.categoria);
    }
  });

  test("tem 'outro', para o que não se encaixa no catálogo", () => {
    expect(documentos.DOCUMENTOS.outro).toBeDefined();
  });
});

describe("montarChecklist", () => {
  test("junta as exigências do mesmo documento num item só", () => {
    const { itens } = montar([
      exigencia("certidao_federal", { pagina: 3 }),
      exigencia("certidao_federal", { pagina: 9 }),
    ]);

    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({
      documento: "certidao_federal",
      nome: documentos.DOCUMENTOS.certidao_federal.nome,
      categoria: "fiscal",
      situacao: "falta",
    });
    expect(itens[0].exigencias.map((e) => e.pagina)).toEqual([3, 9]);
  });

  test("documento marcado como 'tenho', sem validade: tenho", () => {
    const { itens } = montar([exigencia("balanco")], {
      marcados: { balanco: { tem: true, validade: null } },
    });

    expect(itens[0].situacao).toBe("tenho");
  });

  test("certidão que vale até depois do prazo da proposta: tenho", () => {
    const { itens } = montar([exigencia("certidao_fgts")], {
      marcados: { certidao_fgts: { tem: true, validade: "2026-12-10" } },
    });

    expect(itens[0]).toMatchObject({
      situacao: "tenho",
      validade: "2026-12-10",
    });
  });

  test("certidão que vence antes do prazo da proposta: vencido, com a data", () => {
    const { itens } = montar([exigencia("certidao_fgts")], {
      marcados: { certidao_fgts: { tem: true, validade: "2026-12-01" } },
    });

    expect(itens[0]).toMatchObject({
      situacao: "vencido",
      detalhe: expect.stringMatching(/01\/12\/2026/),
    });
  });

  test("sem prazo no edital, a referência é hoje", () => {
    const resultado = documentos.montarChecklist({
      exigencias: [exigencia("certidao_trabalhista")],
      empresa: EMPRESA_ATIVA,
      marcados: { certidao_trabalhista: { tem: true, validade: "2026-11-20" } },
      prazo: null,
      hoje: HOJE,
    });

    expect(resultado.itens[0].situacao).toBe("tenho");
  });

  test("declarações e proposta: a preparar, até marcar como prontas", () => {
    const { itens } = montar([exigencia("declaracoes"), exigencia("proposta")]);

    expect(itens.map((item) => item.situacao)).toEqual([
      "preparar",
      "preparar",
    ]);

    const prontas = montar([exigencia("declaracoes")], {
      marcados: { declaracoes: { tem: true, validade: null } },
    });

    expect(prontas.itens[0].situacao).toBe("tenho");
  });

  test("CNPJ: o Shoyu confere sozinho", () => {
    const { itens } = montar([exigencia("cnpj")]);

    expect(itens[0]).toMatchObject({
      situacao: "conferido",
      detalhe: expect.stringMatching(/ativo/i),
    });
  });

  test("CNPJ de empresa que não está ativa: problema", () => {
    const { itens } = montar([exigencia("cnpj")], {
      empresa: {
        ...EMPRESA_ATIVA,
        pode_licitar: false,
        situacao_cadastral_nome: "BAIXADA",
      },
    });

    expect(itens[0]).toMatchObject({
      situacao: "problema",
      detalhe: expect.stringMatching(/BAIXADA/),
    });
  });

  test("'outro' não junta: cada exigência vira um item", () => {
    const { itens } = montar([
      exigencia("outro", { descricao: "Cadastro no CNES." }),
      exigencia("outro", { descricao: "Filiação à associação." }),
    ]);

    expect(itens.map((item) => item.nome)).toEqual([
      "Cadastro no CNES.",
      "Filiação à associação.",
    ]);
  });

  test("'outro' marcado como 'tenho' vale em qualquer edital com a mesma descrição", () => {
    const { itens } = montar(
      [exigencia("outro", { descricao: "Cadastro no CNES." })],
      {
        marcados: { "outro:cadastro no cnes.": { tem: true, validade: null } },
      },
    );

    expect(itens[0]).toMatchObject({
      chave: "outro:cadastro no cnes.",
      situacao: "tenho",
    });
  });

  test("exigência sem documento (lida antes do catálogo) conta como 'outro'", () => {
    const { itens } = montar([
      { ...exigencia("balanco"), documento: undefined },
    ]);

    expect(itens[0].documento).toBe("outro");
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

  test("resumo: quantos faltam (falta, vencido e problema), a preparar e prontos", () => {
    const { resumo } = montar(
      [
        exigencia("cnpj"),
        exigencia("certidao_federal"),
        exigencia("certidao_fgts"),
        exigencia("balanco"),
        exigencia("declaracoes"),
      ],
      {
        marcados: {
          certidao_fgts: { tem: true, validade: "2026-11-30" },
          balanco: { tem: true, validade: null },
        },
      },
    );

    expect(resumo).toEqual({ total: 5, faltam: 2, preparar: 1, prontos: 2 });
  });

  test("marcação com formato estranho (localStorage mexido) é ignorada", () => {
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
});

describe("verificar", () => {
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

  test("sem sanção, ramo que combina: tudo ok", () => {
    const resultado = porId(
      documentos.verificar({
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
  });

  test("sanção ativa: problema, com o tipo e o órgão", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: {
          situacao: "com_sancoes",
          sancoes: [
            {
              cadastro: "CEIS",
              tipo: "Impedimento de licitar e contratar",
              orgao: "Prefeitura de Campinas",
              fim: "2027-03-01",
            },
          ],
        },
      }),
    );

    expect(resultado.sancoes).toMatchObject({
      situacao: "problema",
      texto: expect.stringMatching(
        /Impedimento de licitar e contratar.*Prefeitura de Campinas/,
      ),
    });
  });

  test("sanções não conferidas (sem a chave do Portal): avisa", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: { situacao: "nao_conferido", sancoes: [] },
      }),
    );

    expect(resultado.sancoes.situacao).toBe("nao_conferido");
  });

  test("ramo do edital diferente do da empresa: alerta", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital({ ramos: [{ id: "obras", nome: "Obras" }] }),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.ramo).toMatchObject({
      situacao: "alerta",
      texto: expect.stringMatching(/CNAE/),
    });
  });

  test("edital sem ramo: não confere o ramo", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital({ ramos: [] }),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.ramo).toBeUndefined();
  });

  test("itens todos exclusivos para ME/EPP e a empresa não é: problema", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: { ...EMPRESA_ATIVA, porte_id: 5 },
        edital: edital({
          itens: [{ tipo_beneficio: 1 }, { tipo_beneficio: 1 }],
        }),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.me_epp.situacao).toBe("problema");
  });

  test("parte exclusiva e a empresa não é ME/EPP: alerta", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: { ...EMPRESA_ATIVA, porte_id: 5 },
        edital: edital({
          itens: [{ tipo_beneficio: 1 }, { tipo_beneficio: 4 }],
        }),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.me_epp).toMatchObject({
      situacao: "alerta",
      texto: expect.stringMatching(/1 de 2/),
    });
  });

  test.each([[1], [3]])(
    "empresa ME/EPP (porte %p) com benefício no edital: ok, lembra de declarar",
    (porte) => {
      const resultado = porId(
        documentos.verificar({
          empresa: { ...EMPRESA_ATIVA, porte_id: porte },
          edital: edital({ itens: [{ tipo_beneficio: 3 }] }),
          sancoes: SEM_SANCOES,
        }),
      );

      expect(resultado.me_epp).toMatchObject({
        situacao: "ok",
        texto: expect.stringMatching(/declarar/),
      });
    },
  );

  test("edital sem benefício para ME/EPP: não confere o porte", () => {
    const resultado = porId(
      documentos.verificar({
        empresa: EMPRESA_ATIVA,
        edital: edital(),
        sancoes: SEM_SANCOES,
      }),
    );

    expect(resultado.me_epp).toBeUndefined();
  });
});

describe("montarChecklist com certidões consultadas pelo Shoyu", () => {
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

  function comCertidoes(certidoes, { marcados = {} } = {}) {
    return documentos.montarChecklist({
      exigencias: [exigencia("certidao_fgts")],
      empresa: EMPRESA_ATIVA,
      marcados,
      certidoes,
      prazo: PRAZO,
      hoje: HOJE,
    }).itens[0];
  }

  test("regular e válida até o prazo: conferido, com a validade", () => {
    expect(comCertidoes({ certidao_fgts: certidao() })).toMatchObject({
      situacao: "conferido",
      detalhe: expect.stringMatching(/negativa.*16\/12\/2026/i),
      certidao: certidao(),
    });
  });

  test("positiva com efeito de negativa: conferido, e diz que vale para licitar", () => {
    const item = comCertidoes({
      certidao_fgts: certidao({ tipo: "positiva_com_efeito_de_negativa" }),
    });

    expect(item).toMatchObject({
      situacao: "conferido",
      detalhe: expect.stringMatching(/efeito de negativa.*vale para licitar/i),
    });
  });

  test("regular, mas vence antes do prazo da proposta: vencido", () => {
    expect(
      comCertidoes({ certidao_fgts: certidao({ validade: "2026-12-01" }) }),
    ).toMatchObject({
      situacao: "vencido",
      detalhe: expect.stringMatching(/01\/12\/2026/),
    });
  });

  test("irregular (positiva): problema", () => {
    expect(
      comCertidoes({
        certidao_fgts: certidao({
          situacao: "irregular",
          tipo: "positiva",
          validade: null,
        }),
      }),
    ).toMatchObject({
      situacao: "problema",
      detalhe: expect.stringMatching(/positiva/i),
    });
  });

  test("a certidão consultada vale mais que a marcação à mão", () => {
    expect(
      comCertidoes(
        {
          certidao_fgts: certidao({
            situacao: "irregular",
            tipo: "positiva",
            validade: null,
          }),
        },
        { marcados: { certidao_fgts: { tem: true, validade: null } } },
      ).situacao,
    ).toBe("problema");
  });

  test("sem certidão consultada daquele documento: vale a marcação", () => {
    const item = comCertidoes(
      { certidao_federal: certidao({ documento: "certidao_federal" }) },
      { marcados: { certidao_fgts: { tem: true, validade: null } } },
    );

    expect(item).toMatchObject({ situacao: "tenho", certidao: null });
  });
});
