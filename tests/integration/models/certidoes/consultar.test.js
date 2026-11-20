const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const infosimples = require("../../../../infra/infosimples.js");
const certidoes = require("../../../../models/certidoes.js");
const empresa = require("../../../../models/empresa.js");

const ativa = require("../../../fixtures/brasilapi/ativa-26546841000192.json");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

// CNPJs que nunca serão de uma empresa de verdade.
const CNPJ = "ZZCERTIDOES001";
const OUTRO_CNPJ = "ZZCERTIDOES002";

const HOJE = new Date("2026-11-18T15:00:00.000Z");

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
  });
}

async function criarEmpresa(cnpj = CNPJ) {
  await empresa.salvar({ ...empresa.converter(ativa), cnpj });
}

function certidao(documento, campos = {}) {
  return {
    documento,
    code: 200,
    regular: true,
    tipo: "negativa",
    validade: "2027-05-16",
    emissao: "2026-11-18",
    codigo: `codigo-${documento}`,
    comprovante: "https://www.exemplo.com/comprovante",
    preco: 0.22,
    ...campos,
  };
}

// Simula a Infosimples: `porDocumento` diz o que cada certidão devolve (um
// objeto, ou um Error lançado). Sem resposta definida, devolve uma
// certidão negativa.
function simularInfosimples(porDocumento = {}) {
  jest.spyOn(infosimples, "configurada").mockReturnValue(true);

  return jest
    .spyOn(infosimples, "consultarCertidao")
    .mockImplementation(async (documento) => {
      const resposta = porDocumento[documento] ?? certidao(documento);

      if (resposta instanceof Error) throw resposta;

      return resposta;
    });
}

async function envelhecerConsultas(horas, cnpj = CNPJ) {
  await database.query({
    text: `
      UPDATE certidoes
      SET consultada_em = consultada_em - make_interval(hours => $2)
      WHERE cnpj = $1;
    `,
    values: [cnpj, horas],
  });
}

async function consultasDoBancoNoDia() {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM certidoes WHERE consultada_em > $1;",
    values: [new Date(HOJE.getTime() - 24 * 60 * 60 * 1000)],
  });

  return resultado.rows[0].total;
}

async function quantasConsultas(cnpj = CNPJ) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM certidoes WHERE cnpj = $1;",
    values: [cnpj],
  });

  return resultado.rows[0].total;
}

describe("consultar", () => {
  test("consulta as três certidões, guarda e devolve cada uma", async () => {
    await criarEmpresa();
    const consulta = simularInfosimples();

    const resultado = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(
      consulta.mock.calls.map(([documento, cnpj]) => [documento, cnpj]),
    ).toEqual([
      ["certidao_federal", CNPJ],
      ["certidao_fgts", CNPJ],
      ["certidao_trabalhista", CNPJ],
    ]);
    expect(resultado.falhas).toEqual({});
    expect(resultado.certidoes.certidao_federal).toEqual({
      documento: "certidao_federal",
      situacao: "regular",
      tipo: "negativa",
      validade: "2027-05-16",
      emissao: "2026-11-18",
      codigo: "codigo-certidao_federal",
      comprovante: "https://www.exemplo.com/comprovante",
      consultada_em: expect.any(String),
    });
    expect(await quantasConsultas()).toBe(3);
  });

  // A página inicial consulta ao achar a empresa e a página do edital
  // consulta ao abrir: se a pessoa abre um edital antes de a primeira
  // terminar (leva até 2 minutos), as duas pagariam as mesmas certidões.
  test("duas consultas ao mesmo tempo da mesma empresa: paga uma vez só", async () => {
    await criarEmpresa();
    const consulta = simularInfosimples();

    const [primeira, segunda] = await Promise.all([
      certidoes.consultar(CNPJ, { hoje: HOJE }),
      certidoes.consultar(CNPJ, { hoje: HOJE }),
    ]);

    expect(consulta).toHaveBeenCalledTimes(3);
    expect(await quantasConsultas()).toBe(3);
    expect(segunda).toEqual(primeira);
  });

  test("certidão positiva: irregular", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_trabalhista: certidao("certidao_trabalhista", {
        regular: false,
        tipo: "positiva",
        validade: null,
      }),
    });

    const resultado = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(resultado.certidoes.certidao_trabalhista.situacao).toBe("irregular");
  });

  test("certidão regular ainda válida: não paga de novo", async () => {
    await criarEmpresa();
    simularInfosimples();
    await certidoes.consultar(CNPJ, { hoje: HOJE });
    await envelhecerConsultas(48);

    jest.restoreAllMocks();
    const consulta = simularInfosimples();
    const segunda = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(consulta).not.toHaveBeenCalled();
    expect(Object.keys(segunda.certidoes)).toHaveLength(3);
    expect(await quantasConsultas()).toBe(3);
  });

  test("certidão vencida: consulta de novo", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_fgts: certidao("certidao_fgts", { validade: "2026-11-30" }),
    });
    await certidoes.consultar(CNPJ, { hoje: HOJE });
    await envelhecerConsultas(48);

    jest.restoreAllMocks();
    const consulta = simularInfosimples();
    const depoisDoVencimento = new Date("2026-12-02T15:00:00.000Z");

    await certidoes.consultar(CNPJ, { hoje: depoisDoVencimento });

    expect(consulta.mock.calls.map(([documento]) => documento)).toEqual([
      "certidao_fgts",
    ]);
  });

  test("consultada há menos de 24 horas sem sucesso: não consulta de novo", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_federal: certidao("certidao_federal", {
        code: 620,
        regular: null,
        tipo: null,
        validade: null,
      }),
    });
    const primeira = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(primeira.falhas.certidao_federal).toMatch(/site oficial/);
    expect(primeira.certidoes.certidao_federal).toBeUndefined();

    jest.restoreAllMocks();
    const consulta = simularInfosimples();
    const segunda = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(consulta).not.toHaveBeenCalled();
    expect(segunda.falhas.certidao_federal).toMatch(/24 horas/);
  });

  test("certidão positiva consultada há menos de 24 horas: não paga de novo", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_fgts: certidao("certidao_fgts", {
        regular: false,
        tipo: "positiva",
        validade: null,
      }),
    });
    await certidoes.consultar(CNPJ, { hoje: HOJE });

    jest.restoreAllMocks();
    const consulta = simularInfosimples();
    const segunda = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(consulta).not.toHaveBeenCalled();
    expect(segunda.certidoes.certidao_fgts.situacao).toBe("irregular");
    expect(segunda.falhas).toEqual({});
  });

  test("erro passageiro e não cobrado (605): pode tentar de novo logo", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_federal: certidao("certidao_federal", {
        code: 605,
        regular: null,
        tipo: null,
        validade: null,
        preco: null,
      }),
    });
    const primeira = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(primeira.falhas.certidao_federal).toMatch(/Tente de novo/);

    jest.restoreAllMocks();
    const consulta = simularInfosimples();

    await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(consulta.mock.calls.map(([documento]) => documento)).toEqual([
      "certidao_federal",
    ]);
  });

  test("Infosimples fora do ar: falha sem guardar, e as outras seguem", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_fgts: new infosimples.ErroInfosimplesIndisponivel("fora"),
    });

    const resultado = await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(resultado.falhas.certidao_fgts).toMatch(/Tente de novo/);
    expect(Object.keys(resultado.certidoes).sort()).toEqual([
      "certidao_federal",
      "certidao_trabalhista",
    ]);
    expect(await quantasConsultas()).toBe(2);
  });

  test("limite de consultas por dia do Shoyu inteiro: para e avisa", async () => {
    // O limite conta as consultas de todas as empresas nas últimas 24 horas,
    // inclusive as que já estão no banco de desenvolvimento.
    const jaFeitas = await consultasDoBancoNoDia();
    const limitePorDia = jaFeitas + 4;

    await criarEmpresa();
    await criarEmpresa(OUTRO_CNPJ);
    simularInfosimples();
    await certidoes.consultar(OUTRO_CNPJ, { hoje: HOJE, limitePorDia });

    jest.restoreAllMocks();
    const consulta = simularInfosimples();
    const resultado = await certidoes.consultar(CNPJ, {
      hoje: HOJE,
      limitePorDia,
    });

    // 3 da outra empresa + 1 desta = 4: as outras duas ficam para amanhã.
    expect(consulta).toHaveBeenCalledTimes(1);
    expect(Object.keys(resultado.falhas)).toHaveLength(2);
    expect(Object.values(resultado.falhas)[0]).toMatch(/limite/);
  });

  test("sem o token: ErroInfosimplesNaoConfigurada", async () => {
    await criarEmpresa();

    await expect(
      certidoes.consultar(CNPJ, { hoje: HOJE }),
    ).rejects.toBeInstanceOf(infosimples.ErroInfosimplesNaoConfigurada);
  });

  test("empresa não cadastrada: null, sem consultar", async () => {
    const consulta = simularInfosimples();

    expect(await certidoes.consultar(CNPJ, { hoje: HOJE })).toBeNull();
    expect(consulta).not.toHaveBeenCalled();
  });
});

describe("aConsultar", () => {
  test("empresa sem nenhuma consulta: as três", async () => {
    await criarEmpresa();
    jest.spyOn(infosimples, "configurada").mockReturnValue(true);

    expect(await certidoes.aConsultar(CNPJ, { hoje: HOJE })).toEqual([
      "certidao_federal",
      "certidao_fgts",
      "certidao_trabalhista",
    ]);
  });

  test("certidões válidas ou consultadas há pouco: nenhuma", async () => {
    await criarEmpresa();
    simularInfosimples({
      certidao_fgts: certidao("certidao_fgts", {
        code: 620,
        regular: null,
        tipo: null,
        validade: null,
      }),
    });
    await certidoes.consultar(CNPJ, { hoje: HOJE });

    expect(await certidoes.aConsultar(CNPJ, { hoje: HOJE })).toEqual([]);
  });

  test("sem o token: nenhuma (não há como consultar)", async () => {
    await criarEmpresa();

    expect(await certidoes.aConsultar(CNPJ, { hoje: HOJE })).toEqual([]);
  });
});

describe("daEmpresa", () => {
  test("a última certidão de cada documento, sem consultar", async () => {
    await criarEmpresa();
    simularInfosimples();
    await certidoes.consultar(CNPJ, { hoje: HOJE });

    jest.restoreAllMocks();
    const consulta = jest.spyOn(infosimples, "consultarCertidao");
    const guardadas = await certidoes.daEmpresa(CNPJ, { hoje: HOJE });

    expect(Object.keys(guardadas).sort()).toEqual([
      "certidao_federal",
      "certidao_fgts",
      "certidao_trabalhista",
    ]);
    expect(consulta).not.toHaveBeenCalled();
  });

  test("tentativa sem sucesso depois de uma certidão: fica a certidão", async () => {
    await criarEmpresa();
    simularInfosimples();
    await certidoes.consultar(CNPJ, { hoje: HOJE });
    await envelhecerConsultas(24 * 200);

    jest.restoreAllMocks();
    simularInfosimples({
      certidao_federal: certidao("certidao_federal", {
        code: 620,
        regular: null,
        tipo: null,
        validade: null,
      }),
    });
    await certidoes.consultar(CNPJ, { hoje: HOJE });

    const guardadas = await certidoes.daEmpresa(CNPJ, { hoje: HOJE });

    expect(guardadas.certidao_federal.codigo).toBe("codigo-certidao_federal");
  });

  test("o link do comprovante some depois de 7 dias (a Infosimples apaga)", async () => {
    await criarEmpresa();
    simularInfosimples();
    await certidoes.consultar(CNPJ, { hoje: HOJE });
    await envelhecerConsultas(24 * 8);

    const guardadas = await certidoes.daEmpresa(CNPJ, { hoje: HOJE });

    expect(guardadas.certidao_federal.comprovante).toBeNull();
  });

  test("empresa sem consulta: vazio", async () => {
    await criarEmpresa();

    expect(await certidoes.daEmpresa(CNPJ, { hoje: HOJE })).toEqual({});
  });
});
