const { execSync } = require("node:child_process");
const monitoramento = require("../../../models/monitoramento.js");

beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

test("indicadoresDoFeed devolve a estrutura esperada", async () => {
  const indicadores = await monitoramento.indicadoresDoFeed();

  expect(indicadores.horasDeGarantia).toBe(3);
  expect(typeof indicadores.abertos).toBe("number");
  expect(typeof indicadores.comGarantia).toBe("number");
  expect(typeof indicadores.semGarantia).toBe("number");
  expect(typeof indicadores.semDetalhes).toBe("number");
  expect(Array.isArray(indicadores.plataformas)).toBe(true);

  for (const linha of indicadores.plataformas) {
    expect(linha).toMatchObject({
      plataforma: expect.any(String),
      total: expect.any(Number),
    });
  }
});
