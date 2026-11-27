const { migrarBancoDeTeste } = require("../../../infra/banco-de-teste.js");
const {
  avaliarAlertas,
  LIMIARES,
} = require("../../../models/alertas-da-coleta.js");
const monitoramento = require("../../../models/monitoramento.js");

beforeAll(async () => {
  await migrarBancoDeTeste();
}, 30000);

test("indicadoresDoFeed devolve a estrutura esperada", async () => {
  const indicadores = await monitoramento.indicadoresDoFeed();

  expect(indicadores.horasDeGarantia).toBe(3);
  expect(typeof indicadores.abertos).toBe("number");
  expect(typeof indicadores.comGarantia).toBe("number");
  expect(typeof indicadores.semGarantia).toBe("number");
  expect(typeof indicadores.semDetalhes).toBe("number");
  expect(Array.isArray(indicadores.plataformas)).toBe(true);

  expect(Array.isArray(indicadores.origem)).toBe(true);

  for (const linha of indicadores.origem) {
    expect(linha).toEqual({
      plataforma: expect.any(String),
      aceitando: expect.any(Number),
      naoAceitando: expect.any(Number),
      naoConfirmado: expect.any(Number),
      divergencias: expect.any(Number),
      motivos24h: expect.any(Object),
    });
  }

  for (const linha of indicadores.plataformas) {
    expect(linha).toMatchObject({
      plataforma: expect.any(String),
      total: expect.any(Number),
    });
  }
});

describe("avaliarAlertas", () => {
  const HORA = 60 * 60;

  // Indicadores de um feed saudável; cada teste muda só o que importa.
  function indicadores(mudancas = {}) {
    return {
      coleta: {
        ultimaIntegra: { id: "a", modo: "incremental", atrasoS: 30 * 60 },
        ultima: {
          modo: "incremental",
          situacao: "finalizada",
          integra: true,
          erros: 0,
          paginasComErro: 0,
          editaisComErro: 0,
          paginasPendentes: 0,
          interrompida: false,
          emAndamentoHaS: null,
        },
        seguidasSemIntegra: 0,
        ...mudancas.coleta,
      },
      exclusoes: {
        abertosPeloPrazo: 100,
        noFeed: 90,
        porMotivo: { sem_conferencia_recente: 5, no_feed: 90 },
        ...mudancas.exclusoes,
      },
      origem: {
        confirmados: 100,
        divergencias: 2,
        taxaDeDivergencia: 0.02,
        ...mudancas.origem,
      },
      cobertura: mudancas.cobertura ?? [
        {
          plataforma: "bll",
          integrada: true,
          abertos: 50,
          verificadosNaOrigem: 45,
          cobertura: 0.9,
        },
      ],
    };
  }

  function codigos(alertas) {
    return alertas.map(({ codigo, nivel }) => `${codigo}:${nivel}`);
  }

  test("feed saudável: nenhum alerta", () => {
    expect(avaliarAlertas(indicadores())).toEqual([]);
  });

  test("cada alerta diz o valor, o limiar e onde está o procedimento", () => {
    const [alerta] = avaliarAlertas(
      indicadores({ coleta: { ultimaIntegra: { atrasoS: 4 * HORA } } }),
    );

    expect(alerta).toEqual({
      codigo: "coleta_atrasada",
      nivel: "critico",
      mensagem: "A última coleta íntegra terminou há 4,0 h.",
      valor: 4 * HORA,
      limiar: LIMIARES.atrasoCriticoS,
      procedimento: "docs/monitoramento.md#coleta-atrasada",
    });
  });

  describe("coleta atrasada", () => {
    test.each([
      [2 * HORA, []],
      [2 * HORA + 1, ["coleta_atrasada:aviso"]],
      [3 * HORA, ["coleta_atrasada:aviso"]],
      [3 * HORA + 1, ["coleta_atrasada:critico"]],
    ])("atraso de %i s", (atrasoS, esperado) => {
      const alertas = avaliarAlertas(
        indicadores({ coleta: { ultimaIntegra: { atrasoS } } }),
      );

      expect(codigos(alertas)).toEqual(esperado);
    });

    test("nenhuma coleta íntegra: crítico", () => {
      const alertas = avaliarAlertas(
        indicadores({ coleta: { ultimaIntegra: null } }),
      );

      expect(codigos(alertas)).toEqual(["coleta_atrasada:critico"]);
    });
  });

  describe("coleta cortada", () => {
    function emAndamento(emAndamentoHaS) {
      return indicadores({
        coleta: {
          ultima: {
            modo: "completa",
            situacao: "em_andamento",
            integra: false,
            erros: 0,
            paginasComErro: 0,
            editaisComErro: 0,
            paginasPendentes: 40,
            interrompida: false,
            emAndamentoHaS,
          },
        },
      });
    }

    test("em andamento há menos de 1 h: nada (a completa roda em lotes)", () => {
      expect(avaliarAlertas(emAndamento(HORA))).toEqual([]);
    });

    test("em andamento há mais de 1 h: aviso, com as páginas pendentes", () => {
      const alertas = avaliarAlertas(emAndamento(HORA + 1));

      expect(codigos(alertas)).toEqual(["coleta_cortada:aviso"]);
      expect(alertas[0].mensagem).toContain("40 páginas pendentes");
    });
  });

  describe("falha parcial", () => {
    const comErro = {
      modo: "incremental",
      situacao: "finalizada",
      integra: false,
      erros: 3,
      paginasComErro: 1,
      editaisComErro: 2,
      paginasPendentes: 1,
      interrompida: false,
      emAndamentoHaS: null,
    };

    test("última terminou com erro: aviso", () => {
      const alertas = avaliarAlertas(
        indicadores({ coleta: { ultima: comErro, seguidasSemIntegra: 1 } }),
      );

      expect(codigos(alertas)).toEqual(["falha_parcial:aviso"]);
      expect(alertas[0].mensagem).toContain("1 páginas e 2 editais com erro");
    });

    test("interrompida: aviso", () => {
      const alertas = avaliarAlertas(
        indicadores({
          coleta: {
            ultima: {
              ...comErro,
              situacao: "interrompida",
              interrompida: true,
            },
            seguidasSemIntegra: 1,
          },
        }),
      );

      expect(alertas[0].mensagem).toContain("foi interrompida");
    });

    test("3 seguidas sem íntegra: crítico", () => {
      const alertas = avaliarAlertas(
        indicadores({ coleta: { ultima: comErro, seguidasSemIntegra: 3 } }),
      );

      expect(codigos(alertas)).toEqual(["falha_parcial:critico"]);
    });
  });

  describe("feed sem garantia", () => {
    test.each([
      [20, []],
      [21, ["feed_sem_garantia:aviso"]],
      [50, ["feed_sem_garantia:aviso"]],
      [51, ["feed_sem_garantia:critico"]],
    ])("%i de 100 sem conferência recente", (semConferencia, esperado) => {
      const alertas = avaliarAlertas(
        indicadores({
          exclusoes: {
            porMotivo: { sem_conferencia_recente: semConferencia },
          },
        }),
      );

      expect(codigos(alertas)).toEqual(esperado);
    });

    test("nenhum edital com prazo aberto: sem alerta (não divide por zero)", () => {
      const alertas = avaliarAlertas(
        indicadores({
          exclusoes: {
            abertosPeloPrazo: 0,
            porMotivo: { sem_conferencia_recente: 0 },
          },
        }),
      );

      expect(alertas).toEqual([]);
    });
  });

  describe("divergências em alta", () => {
    const anteriores = [0.02, 0.03, 0.02].map((taxa) => ({
      origem: { taxaDeDivergencia: taxa },
    }));

    test("mais que o dobro da mediana das anteriores: aviso", () => {
      const alertas = avaliarAlertas(
        indicadores({
          origem: {
            confirmados: 100,
            divergencias: 5,
            taxaDeDivergencia: 0.05,
          },
        }),
        anteriores,
      );

      expect(codigos(alertas)).toEqual(["divergencias_em_alta:aviso"]);
    });

    test("até o dobro da mediana: nada", () => {
      const alertas = avaliarAlertas(
        indicadores({
          origem: {
            confirmados: 100,
            divergencias: 4,
            taxaDeDivergencia: 0.04,
          },
        }),
        anteriores,
      );

      expect(alertas).toEqual([]);
    });

    test("sem histórico, só o limiar fixo vale", () => {
      const abaixo = avaliarAlertas(
        indicadores({
          origem: {
            confirmados: 100,
            divergencias: 10,
            taxaDeDivergencia: 0.1,
          },
        }),
        [],
      );
      const acima = avaliarAlertas(
        indicadores({
          origem: {
            confirmados: 100,
            divergencias: 16,
            taxaDeDivergencia: 0.16,
          },
        }),
        [],
      );

      expect(abaixo).toEqual([]);
      expect(codigos(acima)).toEqual(["divergencias_em_alta:critico"]);
    });

    test("poucas divergências não disparam, nem com taxa alta", () => {
      const alertas = avaliarAlertas(
        indicadores({
          origem: { confirmados: 4, divergencias: 2, taxaDeDivergencia: 0.5 },
        }),
        anteriores,
      );

      expect(alertas).toEqual([]);
    });

    test("ninguém confirmado na origem: sem taxa, sem alerta", () => {
      const alertas = avaliarAlertas(
        indicadores({
          origem: { confirmados: 0, divergencias: 0, taxaDeDivergencia: null },
        }),
        anteriores,
      );

      expect(alertas).toEqual([]);
    });
  });

  describe("cobertura caiu", () => {
    function cobertura(linha) {
      return indicadores({
        cobertura: [
          {
            plataforma: "bll",
            integrada: true,
            abertos: 50,
            ...linha,
          },
        ],
      });
    }

    test.each([
      [0.5, []],
      [0.49, ["cobertura_caiu:aviso"]],
      [0.2, ["cobertura_caiu:aviso"]],
      [0.19, ["cobertura_caiu:critico"]],
    ])("cobertura de %d", (fracao, esperado) => {
      const alertas = avaliarAlertas(
        cobertura({
          cobertura: fracao,
          verificadosNaOrigem: Math.round(fracao * 50),
        }),
      );

      expect(codigos(alertas)).toEqual(esperado);
    });

    test("plataforma sem integração é lacuna, não alerta", () => {
      const alertas = avaliarAlertas(
        cobertura({
          plataforma: "compras_gov",
          integrada: false,
          cobertura: 0,
          verificadosNaOrigem: 0,
        }),
      );

      expect(alertas).toEqual([]);
    });

    test("poucos abertos na plataforma: sem alerta", () => {
      const alertas = avaliarAlertas(
        cobertura({ abertos: 4, cobertura: 0, verificadosNaOrigem: 0 }),
      );

      expect(alertas).toEqual([]);
    });
  });
});
