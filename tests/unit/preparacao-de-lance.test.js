const {
  calcularPiso,
  prepararLance,
  estadoDaSessao,
  alertaDaSessao,
  confirmarPreparacao,
} = require("models/preparacao-de-lance");

describe("preparacao de lance (#162)", () => {
  test("piso sai de custo e margem, arredondado para cima em centavos", () => {
    expect(calcularPiso({ custo: 80, margemPercentual: 25 })).toEqual({
      piso: 100,
    });
    expect(calcularPiso({ custo: 10.001, margemPercentual: 0 }).piso).toBe(
      10.01,
    );
  });

  test("custo ou margem invalidos nao inventam piso", () => {
    expect(calcularPiso({ custo: 0, margemPercentual: 10 }).erro).toMatch(
      /custo/,
    );
    expect(calcularPiso({ custo: 10, margemPercentual: -1 }).erro).toMatch(
      /margem/,
    );
    expect(calcularPiso({}).erro).toBeTruthy();
  });

  test("proximo lance respeita piso e decremento minimo conhecido", () => {
    const preparacao = prepararLance({
      custo: 80,
      margemPercentual: 25,
      melhorLance: 120,
      decrementoMinimo: 5,
    });
    expect(preparacao).toMatchObject({
      piso: 100,
      proximoLance: 115,
      requerConfirmacaoHumana: true,
      lanceAutonomo: false,
    });
  });

  test("sem decremento conhecido sugere um centavo abaixo do melhor", () => {
    expect(
      prepararLance({ custo: 80, margemPercentual: 25, melhorLance: 120 })
        .proximoLance,
    ).toBe(119.99);
  });

  test("nao sugere lance abaixo do piso nem quando ja esta na frente", () => {
    expect(
      prepararLance({
        custo: 80,
        margemPercentual: 25,
        melhorLance: 103,
        decrementoMinimo: 5,
      }).proximoLance,
    ).toBeNull();
    expect(
      prepararLance({
        custo: 80,
        margemPercentual: 25,
        melhorLance: 120,
        posicao: 1,
      }).proximoLance,
    ).toBeNull();
  });

  test("sem melhor lance conhecido nao inventa proximo lance", () => {
    const preparacao = prepararLance({ custo: 80, margemPercentual: 25 });
    expect(preparacao.piso).toBe(100);
    expect(preparacao.proximoLance).toBeNull();
    expect(preparacao.motivo).toMatch(/melhor lance/);
  });

  test("estado da sessao classifica fase e degradacao por atraso", () => {
    const agora = new Date("2026-12-20T12:00:00Z");
    expect(
      estadoDaSessao({ fase: "disputa", atualizadoEm: agora, agora }).estado,
    ).toBe("ativa");
    expect(
      estadoDaSessao({
        fase: "disputa",
        atualizadoEm: new Date("2026-12-20T11:50:00Z"),
        agora,
      }).estado,
    ).toBe("degradada");
    expect(estadoDaSessao({ fase: "aguardando", agora }).estado).toBe(
      "aguardando",
    );
    expect(estadoDaSessao({ fase: "encerrada", agora }).estado).toBe(
      "encerrada",
    );
    expect(estadoDaSessao({ agora }).estado).toBe("desconhecida");
  });

  test("alerta dispara em mudanca de estado e em degradacao", () => {
    expect(alertaDaSessao("aguardando", "ativa")).toMatchObject({
      nivel: "info",
    });
    expect(alertaDaSessao("ativa", "degradada")).toMatchObject({
      nivel: "atencao",
    });
    expect(alertaDaSessao("ativa", "ativa")).toBeNull();
  });

  test("confirmacao humana e obrigatoria e nunca vira lance autonomo", () => {
    const preparacao = prepararLance({
      custo: 80,
      margemPercentual: 25,
      melhorLance: 120,
    });
    expect(confirmarPreparacao(preparacao, { confirmado: false }).erro).toMatch(
      /confirma/,
    );
    expect(confirmarPreparacao(preparacao, { confirmado: true })).toMatchObject(
      {
        confirmado: true,
        lanceAutonomo: false,
        proximoLance: 119.99,
      },
    );
  });
});
