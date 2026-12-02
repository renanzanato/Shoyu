const {
  proximaRodada,
  modoDaRodada,
  rodar,
  rodadaDaHora,
  agendar,
} = require("../../../../infra/scripts/agendar-coletas.js");

// Um erro como o que disparar-coleta.js lança quando o cron responde com
// erro.
function erroDoCron(status) {
  const erro = new Error(`O cron respondeu com status ${status}.`);

  erro.status = status;

  return erro;
}

describe("quando roda", () => {
  test("a próxima rodada é na próxima hora cheia", () => {
    expect(proximaRodada(new Date("2026-11-19T21:15:30Z"))).toEqual(
      new Date("2026-11-19T22:00:00Z"),
    );
  });

  test("na hora cheia exata, a próxima é a hora seguinte", () => {
    expect(proximaRodada(new Date("2026-11-19T22:00:00Z"))).toEqual(
      new Date("2026-11-19T23:00:00Z"),
    );
  });

  test("domingo às 06:00 de Brasília: completa", () => {
    // 22/11/2026 é domingo; 09:00 em UTC são 06:00 em Brasília.
    expect(modoDaRodada(new Date("2026-11-22T09:00:00Z"))).toBe("completa");
  });

  test("nas outras horas, e nos outros dias às 06:00: incremental", () => {
    expect(modoDaRodada(new Date("2026-11-22T10:00:00Z"))).toBe("incremental");
    expect(modoDaRodada(new Date("2026-11-23T09:00:00Z"))).toBe("incremental");
  });

  test("o domingo é o de Brasília: sábado 23:00 em Brasília ainda é sábado", () => {
    // 22/11 02:00 em UTC é sábado, 21/11, 23:00 em Brasília.
    expect(modoDaRodada(new Date("2026-11-22T02:00:00Z"))).toBe("incremental");
  });

  test("limites exatos da hora da completa no fuso de Brasília (UTC-3)", () => {
    // Domingo 05:59:59 em Brasília (08:59:59 UTC): ainda incremental.
    expect(modoDaRodada(new Date("2026-11-22T08:59:59Z"))).toBe("incremental");
    // Domingo 06:00:00 até 06:59:59 em Brasília (09:00:00–09:59:59 UTC): completa.
    expect(modoDaRodada(new Date("2026-11-22T09:00:00Z"))).toBe("completa");
    expect(modoDaRodada(new Date("2026-11-22T09:59:59Z"))).toBe("completa");
    // Domingo 07:00:00 em Brasília (10:00:00 UTC): volta para incremental.
    expect(modoDaRodada(new Date("2026-11-22T10:00:00Z"))).toBe("incremental");
  });
});

describe("uma rodada", () => {
  test("dispara a coleta no modo pedido, fecha com qualidade após origem e diz que deu certo", async () => {
    const disparar = jest
      .fn()
      .mockResolvedValueOnce({ novos: 1, coleta_id: "coleta-inc-1" })
      .mockResolvedValue({ restantes: 0 });

    expect(await rodar("incremental", { disparar, avisar: () => {} })).toBe(
      true,
    );

    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade", { coletaId: "coleta-inc-1" }],
    ]);
  });

  test("depois da coleta, confere a fase nas plataformas de origem e registra a qualidade da rodada", async () => {
    const avisos = [];
    const disparar = jest
      .fn()
      .mockResolvedValueOnce({ novos: 1, coleta_id: "coleta-inc-2" })
      .mockResolvedValueOnce({ salvos: 30 })
      .mockResolvedValueOnce({ orgaos: 0 })
      .mockResolvedValueOnce({ restantes: 0 })
      .mockResolvedValueOnce({ hidratados: 10, restantes: 0 })
      .mockResolvedValueOnce({ conferidos: 120, fases: { aberta: 110 } })
      .mockResolvedValueOnce({
        coleta_id: "coleta-inc-2",
        confirmados: 110,
        divergencias: 2,
        restantes: 0,
      });

    await rodar("incremental", {
      disparar,
      avisar: (texto) => avisos.push(texto),
    });

    const log = avisos.join("\n");
    expect(log).toMatch(/Hidratação de detalhes terminou/);
    expect(log).toMatch(/Conferência na origem terminou/);
    expect(log).toMatch(/"conferidos":120/);
    expect(log).toMatch(/Registro de qualidade da rodada terminou/);
    expect(log.indexOf("Conferência na origem terminou")).toBeLessThan(
      log.indexOf("Registro de qualidade da rodada começou"),
    );
  });

  test("a coleta falhou antes de criar registro: confere a origem mesmo assim, não sobrescreve qualidade anterior e a rodada falha", async () => {
    const avisos = [];
    const disparar = jest
      .fn()
      .mockRejectedValueOnce(erroDoCron(500))
      .mockResolvedValue({});

    expect(
      await rodar("incremental", {
        disparar,
        avisar: (texto) => avisos.push(texto),
      }),
    ).toBe(false);
    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
    ]);
    expect(avisos.join("\n")).toMatch(/qualidade.*ignorado/i);
  });

  test("a coleta falhou após criar registro (coletaId no erro): registra qualidade nessa coleta após origem, mas a rodada falha", async () => {
    const erroInterrompida = new Error("A coleta foi interrompida");
    erroInterrompida.coletaId = "coleta-interrompida-1";
    const disparar = jest
      .fn()
      .mockRejectedValueOnce(erroInterrompida)
      .mockResolvedValue({ restantes: 0 });

    expect(await rodar("completa", { disparar, avisar: () => {} })).toBe(false);
    expect(disparar.mock.calls).toEqual([
      ["completa"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade", { coletaId: "coleta-interrompida-1" }],
    ]);
  });

  test("depois da coleta, os contratos e atas das compras, antes da origem", async () => {
    const avisos = [];
    const disparar = jest.fn().mockResolvedValue({ salvos: 7 });

    await rodar("incremental", {
      disparar,
      avisar: (texto) => avisos.push(texto),
    });

    expect(avisos.join("\n")).toMatch(/Contratos e atas terminaram/);
    expect(avisos.join("\n")).toMatch(/Contratos e atas antigos terminaram/);
  });

  test("contratos e atas falharam: segue até origem e qualidade, mas a rodada falha", async () => {
    const disparar = jest.fn().mockImplementation(async (modo) => {
      if (modo === "atos") throw erroDoCron(503);
      if (modo === "incremental") return { coleta_id: "coleta-atos-erro" };

      return {};
    });

    expect(await rodar("incremental", { disparar, avisar: () => {} })).toBe(
      false,
    );
    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade", { coletaId: "coleta-atos-erro" }],
    ]);
  });

  test("a conferência na origem falhou: ainda registra a qualidade da coleta e a rodada falha", async () => {
    const avisos = [];
    const disparar = jest
      .fn()
      .mockResolvedValueOnce({ novos: 1, coleta_id: "coleta-origem-erro" })
      .mockResolvedValueOnce({ salvos: 30 })
      .mockResolvedValueOnce({ orgaos: 0 })
      .mockResolvedValueOnce({ restantes: 0 })
      .mockResolvedValueOnce({ hidratados: 10, restantes: 0 })
      .mockResolvedValueOnce({ conferidos: 0, restantes: 0 })
      .mockResolvedValueOnce({ enviados: 0, restantes: 0 })
      .mockResolvedValueOnce({ apagados: 0, proximo: null })
      .mockRejectedValueOnce(erroDoCron(502))
      .mockResolvedValueOnce({ restantes: 0 });

    expect(
      await rodar("incremental", {
        disparar,
        avisar: (texto) => avisos.push(texto),
      }),
    ).toBe(false);
    expect(avisos.join("\n")).toMatch(/conferência na origem falhou.*502/i);
    expect(disparar.mock.calls.at(-1)).toEqual([
      "qualidade",
      { coletaId: "coleta-origem-erro" },
    ]);
  });

  test("o registro de qualidade falhou: avisa sem derrubar o agendador e a rodada falha", async () => {
    const avisos = [];
    const disparar = jest.fn().mockImplementation(async (modo) => {
      if (modo === "incremental") return { coleta_id: "coleta-qual-erro" };
      if (modo === "qualidade") throw erroDoCron(500);

      return { restantes: 0 };
    });

    expect(
      await rodar("incremental", {
        disparar,
        avisar: (texto) => avisos.push(texto),
      }),
    ).toBe(false);
    expect(avisos.join("\n")).toMatch(/qualidade.*falhou.*500/i);
  });

  test("incremental sem coleta anterior (409): faz a completa e grava qualidade no coletaId dela", async () => {
    const disparar = jest
      .fn()
      .mockRejectedValueOnce(erroDoCron(409))
      .mockResolvedValueOnce({
        novos: 10,
        coleta_id: "coleta-completa-409",
        restantes: 0,
      })
      .mockResolvedValue({ restantes: 0 });

    await rodar("incremental", { disparar, avisar: () => {} });

    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["completa"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade", { coletaId: "coleta-completa-409" }],
    ]);
  });

  test("outro erro não derruba o agendador: avisa e segue", async () => {
    const avisos = [];
    const disparar = jest.fn().mockRejectedValue(erroDoCron(500));

    await expect(
      rodar("incremental", {
        disparar,
        avisar: (texto) => avisos.push(texto),
      }),
    ).resolves.toBe(false);

    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
    ]);
    expect(avisos.join("\n")).toMatch(/status 500/);
  });

  test("em rodada longa, intercala uma incremental entre etapas e registra qualidade na coleta principal após origem", async () => {
    let agora = new Date("2026-11-22T09:00:00Z");
    const disparar = jest.fn().mockImplementation(async (modo) => {
      if (modo === "completa") {
        return { coleta_id: "coleta-completa-longa", restantes: 0 };
      }
      if (modo === "detalhes") {
        // Hidratação de detalhes demorou 70 minutos.
        agora = new Date(agora.getTime() + 70 * 60 * 1000);
      }
      if (modo === "incremental") {
        return { coleta_id: "coleta-intercalada", restantes: 0 };
      }
      return { restantes: 0 };
    });

    const ok = await rodar("completa", {
      agora: () => agora,
      disparar,
      avisar: () => {},
    });

    expect(ok).toBe(true);
    expect(disparar.mock.calls).toEqual([
      ["completa"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["incremental"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade", { coletaId: "coleta-completa-longa" }],
    ]);
  });
});

// O workflow do GitHub (.github/workflows/coleta.yaml) dispara uma rodada
// por hora: o modo sai da hora em que ela roda.
describe("a rodada da hora (workflow)", () => {
  test("domingo às 06:00 de Brasília: completa", async () => {
    const disparar = jest.fn().mockResolvedValue({});

    const ok = await rodadaDaHora({
      agora: () => new Date("2026-11-22T09:07:00Z"),
      disparar,
      avisar: () => {},
    });

    expect(ok).toBe(true);
    expect(disparar.mock.calls).toEqual([
      ["completa"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade"],
    ]);
  });

  test("nas outras horas: incremental", async () => {
    const disparar = jest.fn().mockResolvedValue({});

    await rodadaDaHora({
      agora: () => new Date("2026-11-19T21:03:00Z"),
      disparar,
      avisar: () => {},
    });

    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade"],
    ]);
  });

  test("a falha volta como false, para o workflow ficar vermelho", async () => {
    const disparar = jest.fn().mockRejectedValue(erroDoCron(500));

    expect(
      await rodadaDaHora({
        agora: () => new Date("2026-11-19T21:03:00Z"),
        disparar,
        avisar: () => {},
      }),
    ).toBe(false);
  });
});

describe("o agendamento", () => {
  test("roda já ao começar e depois a cada hora cheia, no modo de cada hora", async () => {
    let agora = new Date("2026-11-22T07:30:00Z");
    const esperas = [];
    const disparar = jest.fn().mockResolvedValue({});

    await agendar({
      agora: () => agora,
      esperar: async (ms) => {
        esperas.push(ms);
        agora = new Date(agora.getTime() + ms);
      },
      disparar,
      avisar: () => {},
      limiteDeRodadas: 3,
    });

    // 07:30 UTC (já), 08:00 UTC e 09:00 UTC (domingo, 06:00 em Brasília).
    expect(disparar.mock.calls).toEqual([
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade"],
      ["incremental"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade"],
      ["completa"],
      ["atos"],
      ["atos-antigos"],
      ["revalidacao"],
      ["detalhes"],
      ["resultados"],
      ["avisos"],
      ["perfis"],
      ["origem"],
      ["qualidade"],
    ]);
    expect(esperas).toEqual([30 * 60 * 1000, 60 * 60 * 1000]);
  });

  test("a rodada que passou da hora não acumula: espera a próxima hora cheia", async () => {
    let agora = new Date("2026-11-19T10:00:00Z");
    const esperas = [];
    // Cada coleta leva 90 minutos: a das 11:00 já passou quando ela acaba.
    const disparar = jest.fn().mockImplementation(async (modo) => {
      if (["incremental", "completa"].includes(modo)) {
        agora = new Date(agora.getTime() + 90 * 60 * 1000);
      }
    });

    await agendar({
      agora: () => agora,
      esperar: async (ms) => {
        esperas.push(ms);
        agora = new Date(agora.getTime() + ms);
      },
      disparar,
      avisar: () => {},
      limiteDeRodadas: 2,
    });

    // Terminou às 11:30: espera até 12:00.
    expect(esperas).toEqual([30 * 60 * 1000]);
  });
});
