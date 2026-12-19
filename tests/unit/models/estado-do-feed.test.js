const { avaliarFeed } = require("models/estado-do-feed");
describe("estado do feed", () => {
  test("coleta atrasada e sem garantia vira degradado honesto", () => {
    const r = avaliarFeed({
      editais: { abertos: 100, comGarantia: 0, semGarantia: 100 },
      qualidade: {
        alertas: [{ codigo: "coleta_atrasada", nivel: "critico" }],
        indicadores: { atrasoDaUltimaColetaIntegraMinutos: 600 },
      },
      coleta: { ultimaIntegraEm: "2026-12-19T02:00:00Z" },
    });
    expect(r.estado).toBe("degradado");
    expect(r.publicavel).toBe(false);
    expect(r.motivos).toContain("coleta_atrasada");
    expect(r.cobertura).toBe(0);
    expect(r.atraso_minutos).toBe(600);
  });
  test("com garantia e sem alerta critico publica", () => {
    const r = avaliarFeed({
      editais: { abertos: 100, comGarantia: 80, semGarantia: 20 },
      qualidade: {
        alertas: [],
        indicadores: { atrasoDaUltimaColetaIntegraMinutos: 30 },
      },
      coleta: {},
    });
    expect(r).toMatchObject({ estado: "ok", publicavel: true, cobertura: 0.8 });
  });
});

test("sem coleta nem qualidade nao quebra e degrada honesto", () => {
  const { avaliarFeed } = require("../../../models/estado-do-feed");
  const r = avaliarFeed({
    editais: { abertos: 10, comGarantia: 0 },
    qualidade: null,
    coleta: null,
  });
  expect(r.estado).toBe("degradado");
  expect(r.publicavel).toBe(false);
  expect(r.ultima_coleta_integra_em).toBeNull();
});
