const {
  urlDoStatus,
  conferirAlertas,
} = require("../../../../infra/scripts/conferir-qualidade.js");

describe("urlDoStatus", () => {
  test("STATUS_URL vale primeiro", () => {
    expect(
      urlDoStatus({
        STATUS_URL: "https://shoyu.exemplo/api/v1/status",
        CRON_URL: "http://localhost:3000/api/v1/cron",
      }),
    ).toBe("https://shoyu.exemplo/api/v1/status");
  });

  test("sem STATUS_URL, sai do CRON_URL", () => {
    expect(urlDoStatus({ CRON_URL: "http://maquina:3000/api/v1/cron" })).toBe(
      "http://maquina:3000/api/v1/status",
    );
  });

  test("sem nenhuma, o servidor local", () => {
    expect(urlDoStatus({})).toBe("http://localhost:3000/api/v1/status");
  });
});

describe("conferirAlertas", () => {
  function comAlertas(alertas) {
    return async () => ({ qualidade: { alertas } });
  }

  const aviso = {
    codigo: "coleta_atrasada",
    nivel: "aviso",
    mensagem: "A última coleta íntegra terminou há 2,5 h.",
    procedimento: "docs/monitoramento.md#coleta-atrasada",
  };
  const critico = {
    codigo: "falha_parcial",
    nivel: "critico",
    mensagem: "3 coletas seguidas terminaram com erro ou interrompidas.",
    procedimento: "docs/monitoramento.md#falha-parcial",
  };

  test("sem alertas: ok", async () => {
    const avisar = jest.fn();

    expect(
      await conferirAlertas({ buscarStatus: comAlertas([]), avisar }),
    ).toBe(true);
    expect(avisar).toHaveBeenCalledWith("Qualidade do feed: nenhum alerta.");
  });

  test("só aviso: ok, mas imprime", async () => {
    const avisar = jest.fn();

    expect(
      await conferirAlertas({ buscarStatus: comAlertas([aviso]), avisar }),
    ).toBe(true);
    expect(avisar).toHaveBeenCalledWith(
      "[aviso] coleta_atrasada: A última coleta íntegra terminou há 2,5 h. (ver docs/monitoramento.md#coleta-atrasada)",
    );
  });

  test("algum crítico: falha, e imprime todos", async () => {
    const avisar = jest.fn();

    expect(
      await conferirAlertas({
        buscarStatus: comAlertas([aviso, critico]),
        avisar,
      }),
    ).toBe(false);
    expect(avisar).toHaveBeenCalledTimes(2);
  });

  test("status fora do ar: falha", async () => {
    const avisar = jest.fn();

    expect(
      await conferirAlertas({
        buscarStatus: async () => {
          throw new Error("connect ECONNREFUSED");
        },
        avisar,
      }),
    ).toBe(false);
    expect(avisar.mock.calls[0][0]).toContain("ECONNREFUSED");
  });
});
