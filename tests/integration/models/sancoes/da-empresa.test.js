const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const transparencia = require("../../../../infra/transparencia.js");
const empresa = require("../../../../models/empresa.js");
const sancoes = require("../../../../models/sancoes.js");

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

// CNPJ que nunca será de uma empresa de verdade (o banco só confere o
// formato).
const CNPJ = "ZZSANCOES00100";

const HOJE = new Date("2026-11-18T15:00:00.000Z");

const ATIVA = {
  cadastro: "CEIS",
  tipo: "Impedimento de licitar e contratar",
  orgao: "Prefeitura Municipal de Campinas",
  inicio: "2026-03-10",
  fim: "2027-03-10",
  abrangencia: null,
  link: null,
};

const SEM_FIM = { ...ATIVA, cadastro: "CNEP", fim: null };
const TERMINADA = { ...ATIVA, inicio: "2020-02-01", fim: "2022-02-01" };
const TERMINA_HOJE = { ...ATIVA, fim: "2026-11-18" };

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

async function criarEmpresa() {
  await empresa.salvar({ ...empresa.converter(ativa), cnpj: CNPJ });
}

function simularPortal(...respostas) {
  let chamada = 0;

  jest.spyOn(transparencia, "configurada").mockReturnValue(true);

  return jest
    .spyOn(transparencia, "consultarSancoes")
    .mockImplementation(async () => {
      const resposta = respostas[Math.min(chamada++, respostas.length - 1)];

      if (resposta instanceof Error) throw resposta;

      return resposta;
    });
}

async function envelhecerConsulta(horas) {
  await database.query({
    text: `
      UPDATE empresas
      SET sancoes_conferidas_em = $2::timestamptz - make_interval(hours => $3)
      WHERE cnpj = $1;
    `,
    values: [CNPJ, HOJE.toISOString(), horas],
  });
}

test("sem a chave do Portal: não conferido, sem consultar", async () => {
  await criarEmpresa();
  const consulta = jest.spyOn(transparencia, "consultarSancoes");

  expect(await sancoes.daEmpresa(CNPJ, { hoje: HOJE })).toEqual({
    situacao: "nao_conferido",
    sancoes: [],
    conferidas_em: null,
  });
  expect(consulta).not.toHaveBeenCalled();
});

test("sem sanção: sem_sancoes, e guarda quando conferiu", async () => {
  await criarEmpresa();
  simularPortal([]);

  const resultado = await sancoes.daEmpresa(CNPJ, { hoje: HOJE });

  expect(resultado).toEqual({
    situacao: "sem_sancoes",
    sancoes: [],
    conferidas_em: expect.any(String),
  });
});

test("só as sanções que ainda valem (sem fim, ou que terminam hoje ou depois)", async () => {
  await criarEmpresa();
  simularPortal([ATIVA, SEM_FIM, TERMINADA, TERMINA_HOJE]);

  const resultado = await sancoes.daEmpresa(CNPJ, { hoje: HOJE });

  expect(resultado.situacao).toBe("com_sancoes");
  expect(resultado.sancoes).toEqual([ATIVA, SEM_FIM, TERMINA_HOJE]);
});

test("só sanções que já terminaram: sem_sancoes", async () => {
  await criarEmpresa();
  simularPortal([TERMINADA]);

  expect((await sancoes.daEmpresa(CNPJ, { hoje: HOJE })).situacao).toBe(
    "sem_sancoes",
  );
});

test("consultou há menos de 24 horas: usa o guardado", async () => {
  await criarEmpresa();
  const consulta = simularPortal([ATIVA], []);

  await sancoes.daEmpresa(CNPJ, { hoje: HOJE });
  await envelhecerConsulta(23);
  const segunda = await sancoes.daEmpresa(CNPJ, { hoje: HOJE });

  expect(consulta).toHaveBeenCalledTimes(1);
  expect(segunda.sancoes).toEqual([ATIVA]);
});

test("consultou há mais de 24 horas: consulta de novo", async () => {
  await criarEmpresa();
  const consulta = simularPortal([ATIVA], []);

  await sancoes.daEmpresa(CNPJ, { hoje: HOJE });
  await envelhecerConsulta(25);
  const segunda = await sancoes.daEmpresa(CNPJ, { hoje: HOJE });

  expect(consulta).toHaveBeenCalledTimes(2);
  expect(segunda.situacao).toBe("sem_sancoes");
});

test("guardado vale com a data de hoje: sanção que terminou depois da consulta sai", async () => {
  await criarEmpresa();
  simularPortal([TERMINA_HOJE]);

  await sancoes.daEmpresa(CNPJ, { hoje: HOJE });
  const amanha = new Date(HOJE.getTime() + 20 * 60 * 60 * 1000);

  expect((await sancoes.daEmpresa(CNPJ, { hoje: amanha })).situacao).toBe(
    "sem_sancoes",
  );
});

test("Portal fora do ar, com consulta antiga guardada: usa a antiga", async () => {
  await criarEmpresa();
  simularPortal(
    [ATIVA],
    new transparencia.ErroTransparenciaIndisponivel("fora do ar"),
  );

  await sancoes.daEmpresa(CNPJ, { hoje: HOJE });
  await envelhecerConsulta(48);

  expect(await sancoes.daEmpresa(CNPJ, { hoje: HOJE })).toMatchObject({
    situacao: "com_sancoes",
    sancoes: [ATIVA],
  });
});

test("Portal fora do ar, sem consulta guardada: não conferido", async () => {
  await criarEmpresa();
  simularPortal(new transparencia.ErroTransparenciaIndisponivel("fora do ar"));

  expect((await sancoes.daEmpresa(CNPJ, { hoje: HOJE })).situacao).toBe(
    "nao_conferido",
  );
});

test("empresa não cadastrada: não conferido, sem consultar", async () => {
  const consulta = simularPortal([]);

  expect((await sancoes.daEmpresa(CNPJ, { hoje: HOJE })).situacao).toBe(
    "nao_conferido",
  );
  expect(consulta).not.toHaveBeenCalled();
});
