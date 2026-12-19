const { estimarChanceVitoria } = require("../../../models/chance-de-vitoria");

describe("chance de vitoria", () => {
  test("sem base suficiente nao inventa numero", () => {
    const r = estimarChanceVitoria({
      semelhantes: 12,
      vitorias: 3,
      taxaBaseSegmento: 0.2,
    });
    expect(r.estado).toBe("sem_base_suficiente");
    expect(r.chance).toBeNull();
    expect(r.base).toEqual({ semelhantes: 12, minimo: 30 });
    expect(r.mensagem).toMatch(/sem base suficiente/i);
  });
  test("inelegivel nomeia pendencia e nao da numero", () => {
    const r = estimarChanceVitoria({
      semelhantes: 80,
      vitorias: 20,
      taxaBaseSegmento: 0.2,
      elegivel: false,
      pendencias: ["certidao vencida"],
    });
    expect(r.estado).toBe("inelegivel");
    expect(r.chance).toBeNull();
    expect(r.pendencias).toEqual(["certidao vencida"]);
  });
  test("com base da chance com faixa, fatores com teto e versao", () => {
    const r = estimarChanceVitoria({
      semelhantes: 100,
      vitorias: 25,
      taxaBaseSegmento: 0.2,
      ajustes: [
        { nome: "preco", logOdds: 5 },
        { nome: "concorrencia", logOdds: -5 },
      ],
    });
    expect(r.estado).toBe("estimada");
    expect(r.chance).toBeGreaterThan(0.01);
    expect(r.chance).toBeLessThan(0.95);
    expect(r.faixa.minima).toBeLessThan(r.chance);
    expect(r.faixa.maxima).toBeGreaterThan(r.chance);
    expect(r.fatores[0].logOddsAplicado).toBeLessThanOrEqual(0.7);
    expect(r.fatores[1].logOddsAplicado).toBeGreaterThanOrEqual(-0.7);
    expect(r.versaoModelo).toBe("chance-v1");
  });
  test("nunca zero nem cem", () => {
    const r = estimarChanceVitoria({
      semelhantes: 1000,
      vitorias: 1000,
      taxaBaseSegmento: 0.99,
      ajustes: [{ nome: "preco", logOdds: 0.7 }],
    });
    expect(r.chance).toBeLessThanOrEqual(0.95);
    expect(r.faixa.maxima).toBeLessThan(1);
  });
});
