const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const origem = require("../../../../infra/origem.js");
const edital = require("../../../../models/edital.js");
const conferenciaNaOrigem = require("../../../../models/conferencia-na-origem.js");

// A cada rodada, o Shoyu abre a página pública dos editais nas plataformas
// que ele lê (models/fase-na-origem.js) e guarda a fase que encontrou
// (tabela conferencias_na_origem).

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-conferencia-na-origem-";

const PCP = "https://www.portaldecompraspublicas.com.br/processos/MG/x-505959";
const BLL = "https://bllcompras.com/Process/ProcessView?param1=[gkz]abc";
const LICITANET = "https://licitanet.com.br/sessao/195943";

function pagina(nome) {
  return fs.readFileSync(
    path.join(__dirname, "../../../fixtures/origem", `${nome}.html`),
    "utf8",
  );
}

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function criar(nome, { link, prazoEmDias = 10, situacao = 1 } = {}) {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: `Objeto ${nome}`,
    modalidadeId: 6,
    situacaoCompraId: situacao,
    dataAberturaProposta: daquiADias(-5),
    dataEncerramentoProposta: daquiADias(prazoEmDias),
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    linkSistemaOrigem: link,
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "11111111000111" },
  });

  return PREFIXO + nome;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function conferencia(numero) {
  const resultado = await database.query({
    text: `
      SELECT conferencias_na_origem.*
      FROM conferencias_na_origem
      JOIN editais ON editais.id = conferencias_na_origem.edital_id
      WHERE editais.numero_controle_pncp = $1;
    `,
    values: [numero],
  });

  return resultado.rows[0] ?? null;
}

async function conferidaHa(numero, intervalo) {
  await database.query({
    text: `
      UPDATE conferencias_na_origem SET conferido_em = now() - $2::interval
      FROM editais
      WHERE editais.id = conferencias_na_origem.edital_id
        AND editais.numero_controle_pncp = $1;
    `,
    values: [numero, intervalo],
  });
}

function simularPaginas(porLink) {
  return jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    if (porLink[url] instanceof Error) throw porLink[url];
    if (porLink[url] === undefined) throw new Error(`não simulado: ${url}`);

    return porLink[url];
  });
}

function conferir(numeros, opcoes = {}) {
  return conferenciaNaOrigem.conferir({
    numerosDeControle: numeros,
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });
}

function haPouco(data) {
  return Date.now() - new Date(data).getTime() < 60 * 1000;
}

test("lê a página e guarda a fase, o texto, o prazo e a hora", async () => {
  const numero = await criar("pcp", { link: PCP });
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  const resultado = await conferir([numero]);

  expect(resultado).toEqual({
    conferidos: 1,
    fases: { aberta: 1 },
    restantes: 0,
  });
  const guardada = await conferencia(numero);
  expect(guardada).toMatchObject({
    plataforma: "portal_de_compras_publicas",
    url: PCP,
    fase: "aberta",
    texto: "Recebendo propostas",
    encerramento: new Date("2026-11-23T14:59:00Z"),
    erro: null,
  });
  expect(haPouco(guardada.conferido_em)).toBe(true);
});

test("homologado na BLL com o PNCP dizendo divulgada: encerrada", async () => {
  const numero = await criar("bll", { link: BLL });
  simularPaginas({ [BLL]: pagina("bll-homologado") });

  await conferir([numero]);

  expect(await conferencia(numero)).toMatchObject({
    plataforma: "bll",
    fase: "encerrada",
    texto: "HOMOLOGADO",
  });
});

test("plataforma que o Shoyu não lê: nem abre a página", async () => {
  const numero = await criar("licitanet", { link: LICITANET });
  const baixar = simularPaginas({});

  const resultado = await conferir([numero]);

  expect(resultado.conferidos).toBe(0);
  expect(baixar).not.toHaveBeenCalled();
  expect(await conferencia(numero)).toBeNull();
});

test("a página não abriu: guarda o erro, com a fase desconhecida", async () => {
  const numero = await criar("fora-do-ar", { link: PCP });
  simularPaginas({ [PCP]: new Error("A plataforma respondeu com status 503") });

  const resultado = await conferir([numero]);

  expect(resultado.fases).toEqual({ desconhecida: 1 });
  expect(await conferencia(numero)).toMatchObject({
    fase: "desconhecida",
    texto: null,
    encerramento: null,
    erro: "A plataforma respondeu com status 503",
  });
});

test("revogada ou anulada no PNCP, ou com o prazo vencido há mais de 7 dias: não confere", async () => {
  const numeros = [
    await criar("revogada", { link: PCP, situacao: 2 }),
    await criar("vencido", { link: PCP, prazoEmDias: -8 }),
  ];
  const baixar = simularPaginas({});

  expect((await conferir(numeros)).conferidos).toBe(0);
  expect(baixar).not.toHaveBeenCalled();
});

test("o prazo do PNCP venceu há pouco: confere, a origem pode ter outro prazo", async () => {
  const numero = await criar("venceu-ontem", { link: PCP, prazoEmDias: -1 });
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  expect((await conferir([numero])).conferidos).toBe(1);
});

test("conferida há menos de 1 hora fica para depois; a mais antiga vai primeiro", async () => {
  const recente = await criar("recente", { link: PCP });
  const antiga = await criar("antiga", { link: BLL });
  simularPaginas({
    [PCP]: pagina("pcp-recebendo-propostas"),
    [BLL]: pagina("bll-recepcao-de-propostas"),
  });
  await conferir([recente, antiga]);
  await conferidaHa(recente, "10 minutes");
  await conferidaHa(antiga, "2 hours");

  const resultado = await conferir([recente, antiga]);

  expect(resultado.conferidos).toBe(1);
  expect(haPouco((await conferencia(antiga)).conferido_em)).toBe(true);
  expect(haPouco((await conferencia(recente)).conferido_em)).toBe(false);
});

test("limite por rodada: confere os primeiros e conta os que faltam", async () => {
  const numeros = [
    await criar("um", { link: PCP }),
    await criar("dois", { link: PCP }),
    await criar("tres", { link: PCP }),
  ];
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  expect(await conferir(numeros, { limite: 2 })).toMatchObject({
    conferidos: 2,
    restantes: 1,
  });
  expect(await conferir(numeros, { limite: 2 })).toMatchObject({
    conferidos: 1,
    restantes: 0,
  });
});

test("espera entre uma página e outra, para não sobrecarregar a plataforma", async () => {
  const numeros = [
    await criar("a", { link: PCP }),
    await criar("b", { link: PCP }),
  ];
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });
  const esperar = jest.fn(async () => {});

  await conferir(numeros, { pausaMs: 1500, esperar });

  expect(esperar).toHaveBeenCalledTimes(1);
  expect(esperar).toHaveBeenCalledWith(1500);
});
