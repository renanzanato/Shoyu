const fs = require("node:fs");
const path = require("node:path");
const database = require("../../../../infra/database.js");
const origem = require("../../../../infra/origem.js");
const edital = require("../../../../models/edital.js");
const conferenciaNaOrigem = require("../../../../models/conferencia-na-origem.js");

// A cada rodada, o Shoyu abre a página pública dos editais nas plataformas
// que ele lê (models/fase-na-origem.js) e guarda a fase que encontrou
// (tabela conferencias_na_origem).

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

// Os números de cada página da BLL, como o PNCP publica: a página só vale
// se for do mesmo processo (models/fase-na-origem.js).
const NUMEROS_NA_BLL = { numeroCompra: "PE 093/2025", processo: "0534/2025" };

async function criar(
  nome,
  {
    link,
    prazoEmDias = 10,
    situacao = 1,
    numeros = NUMEROS_NA_BLL,
    atualizadoEm = "2026-11-01T10:00:00",
  } = {},
) {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: `Objeto ${nome}`,
    modalidadeId: 6,
    situacaoCompraId: situacao,
    dataAberturaProposta: daquiADias(-5),
    dataEncerramentoProposta: daquiADias(prazoEmDias),
    dataAtualizacaoGlobal: atualizadoEm,
    linkSistemaOrigem: link,
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "11111111000111" },
    ...numeros,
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
      UPDATE conferencias_na_origem SET
        conferido_em = now() - $2::interval,
        confirmado_em = CASE WHEN confirmado_em IS NULL THEN NULL
          ELSE now() - $2::interval END
      FROM editais
      WHERE editais.id = conferencias_na_origem.edital_id
        AND editais.numero_controle_pncp = $1;
    `,
    values: [numero, intervalo],
  });
}

// porLink: o HTML de cada link, ou o erro que infra/origem.js daria.
function simularPaginas(porLink) {
  return jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    if (porLink[url] instanceof Error) throw porLink[url];
    if (porLink[url] === undefined) throw new Error(`não simulado: ${url}`);

    return { html: porLink[url], urlFinal: url };
  });
}

function falha(motivo, mensagem = `falhou: ${motivo}`) {
  return Object.assign(new Error(mensagem), { name: "ErroDaOrigem", motivo });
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

function emHoras(de, ate) {
  return (new Date(ate) - new Date(de)) / (60 * 60 * 1000);
}

test("lê a página e guarda o estado, a fase, o texto, o prazo, a hora e a validade", async () => {
  const numero = await criar("pcp", { link: PCP });
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  const resultado = await conferir([numero]);

  expect(resultado).toEqual({
    conferidos: 1,
    estados: { aceitando: 1 },
    motivos: {},
    adiados: 0,
    proximo: null,
    restantes: 0,
  });
  const guardada = await conferencia(numero);
  expect(guardada).toMatchObject({
    plataforma: "portal_de_compras_publicas",
    url: PCP,
    url_final: PCP,
    estado: "aceitando",
    fase: "aberta",
    texto: "Recebendo propostas",
    encerramento: new Date("2027-11-23T14:59:00Z"),
    motivo: null,
    tentativa_resultado: "confirmado",
    erro: null,
  });
  expect(haPouco(guardada.conferido_em)).toBe(true);
  expect(guardada.confirmado_em).toEqual(guardada.conferido_em);
  expect(emHoras(guardada.confirmado_em, guardada.valido_ate)).toBe(3);
});

test("homologado na BLL com o PNCP dizendo divulgada: não aceitando por 7 dias", async () => {
  const numero = await criar("bll", { link: BLL });
  simularPaginas({ [BLL]: pagina("bll-homologado") });

  await conferir([numero]);

  const guardada = await conferencia(numero);
  expect(guardada).toMatchObject({
    plataforma: "bll",
    estado: "nao_aceitando",
    fase: "encerrada",
    texto: "HOMOLOGADO",
  });
  expect(emHoras(guardada.confirmado_em, guardada.valido_ate)).toBe(7 * 24);
});

test("página da BLL de outro processo: não confirmado, nada confirmado", async () => {
  const numero = await criar("outro-processo", {
    link: BLL,
    numeros: { numeroCompra: "PE 093/2025", processo: "0999/2025" },
  });
  simularPaginas({ [BLL]: pagina("bll-homologado") });

  const resultado = await conferir([numero]);

  expect(resultado.motivos).toEqual({ pagina_de_outro_processo: 1 });
  expect(await conferencia(numero)).toMatchObject({
    estado: "nao_confirmado",
    confirmado_em: null,
    tentativa_resultado: "pagina_de_outro_processo",
  });
});

test("plataforma que o Shoyu não lê: nem abre a página", async () => {
  const numeros = [
    await criar("licitanet", { link: LICITANET }),
    await criar("bll-org", {
      link: "https://bll.org.br/Process/ProcessView?param1=x",
    }),
    await criar("bnc-org", {
      link: "https://bnc.org.br/Process/ProcessView?param1=x",
    }),
    await criar("bb-v1", {
      link: "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
    }),
    await criar("bb-v2", {
      link: "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/2",
    }),
    await criar("bll-parecido", {
      link: "https://bllcompras.com.evil.com/Process/ProcessView?param1=x",
    }),
    await criar("bll-na-query", {
      link: "https://evil.com/?next=https://bllcompras.com/Process/1",
    }),
  ];
  const baixar = simularPaginas({});

  const resultado = await conferir(numeros);

  expect(resultado.conferidos).toBe(0);
  expect(baixar).not.toHaveBeenCalled();

  for (const numero of numeros) {
    expect(await conferencia(numero)).toBeNull();
  }
});

test("bnccompras.com entra na fila de conferência e grava plataforma bnc", async () => {
  const BNC = "https://bnccompras.com/Process/ProcessView?param1=[gkz]bnc";
  const numero = await criar("bnc", { link: BNC });
  simularPaginas({ [BNC]: pagina("bll-homologado") });

  const resultado = await conferir([numero]);

  expect(resultado.conferidos).toBe(1);
  expect(await conferencia(numero)).toMatchObject({
    plataforma: "bnc",
    estado: "nao_aceitando",
    fase: "encerrada",
    texto: "HOMOLOGADO",
  });
});

test("a página não abriu: guarda a tentativa e o motivo, sem confirmar nada", async () => {
  const numero = await criar("fora-do-ar", { link: PCP });
  simularPaginas({
    [PCP]: falha("link_indisponivel", "A plataforma respondeu com status 503"),
  });

  const resultado = await conferir([numero]);

  expect(resultado.estados).toEqual({ nao_confirmado: 1 });
  expect(resultado.motivos).toEqual({ link_indisponivel: 1 });
  expect(await conferencia(numero)).toMatchObject({
    estado: "nao_confirmado",
    fase: "desconhecida",
    texto: null,
    encerramento: null,
    confirmado_em: null,
    valido_ate: null,
    tentativa_resultado: "link_indisponivel",
    erro: "A plataforma respondeu com status 503",
  });
});

test.each(["timeout", "link_indisponivel", "bloqueado", "limite_de_consulta"])(
  "%s depois de um HOMOLOGADO: a confirmação continua valendo",
  async (motivo) => {
    const numero = await criar(`homologado-${motivo}`, { link: BLL });
    simularPaginas({ [BLL]: pagina("bll-homologado") });
    await conferir([numero]);
    const confirmada = await conferencia(numero);
    await conferidaHa(numero, "2 hours");
    jest.restoreAllMocks();
    simularPaginas({ [BLL]: falha(motivo) });

    await conferir([numero]);

    const depois = await conferencia(numero);
    expect(depois).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto: "HOMOLOGADO",
      valido_ate: confirmada.valido_ate,
      tentativa_resultado: motivo,
      erro: `falhou: ${motivo}`,
    });
    expect(haPouco(depois.conferido_em)).toBe(true);
    expect(haPouco(depois.confirmado_em)).toBe(false);
  },
);

test("timeout depois de um aceitando: o aceitando fica até vencer (3 h)", async () => {
  const numero = await criar("aceitando-timeout", {
    link: BLL,
    numeros: {
      numeroCompra: "040",
      processo: "176/2026",
    },
  });
  simularPaginas({ [BLL]: pagina("bll-recepcao-de-propostas") });
  await conferir([numero]);
  await conferidaHa(numero, "70 minutes");
  jest.restoreAllMocks();
  simularPaginas({ [BLL]: falha("timeout") });

  await conferir([numero]);

  expect(await conferencia(numero)).toMatchObject({
    estado: "aceitando",
    tentativa_resultado: "timeout",
  });
});

test("fase desconhecida depois de um aceitando: a página não mostra mais a recepção, o aceitando cai", async () => {
  const numeros = { numeroCompra: "040", processo: "176/2026" };
  const numero = await criar("aceitando-depois-desconhecida", {
    link: BLL,
    numeros,
  });
  simularPaginas({ [BLL]: pagina("bll-recepcao-de-propostas") });
  await conferir([numero]);
  await conferidaHa(numero, "70 minutes");
  jest.restoreAllMocks();
  simularPaginas({
    [BLL]: pagina("bll-recepcao-de-propostas").replace(
      'value="RECEPÇÃO DE PROPOSTAS"',
      'value="FASE NOVA"',
    ),
  });

  await conferir([numero]);

  expect(await conferencia(numero)).toMatchObject({
    estado: "nao_confirmado",
    fase: "desconhecida",
    texto: "FASE NOVA",
    confirmado_em: null,
    valido_ate: null,
    tentativa_resultado: "fase_desconhecida",
  });
});

test("limite de consulta: a plataforma fica fora do resto da rodada; as outras seguem", async () => {
  const BLL_2 = BLL.replace("abc", "def");
  const numeros = [
    await criar("limite-1", { link: BLL, prazoEmDias: 1 }),
    await criar("limite-2", { link: BLL_2, prazoEmDias: 2 }),
    await criar("limite-pcp", { link: PCP, prazoEmDias: 3 }),
  ];
  const baixar = simularPaginas({
    [BLL]: falha("limite_de_consulta"),
    [BLL_2]: pagina("bll-homologado"),
    [PCP]: pagina("pcp-recebendo-propostas"),
  });

  const resultado = await conferir(numeros);

  expect(resultado).toEqual({
    conferidos: 2,
    estados: { nao_confirmado: 1, aceitando: 1 },
    motivos: { limite_de_consulta: 1 },
    adiados: 1,
    proximo: { continuar: true },
    restantes: 1,
  });
  expect(baixar).not.toHaveBeenCalledWith(BLL_2);
  expect(await conferencia(numeros[1])).toBeNull();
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
    [BLL]: pagina("bll-homologado"),
  });
  await conferir([recente, antiga]);
  await conferidaHa(recente, "10 minutes");
  await conferidaHa(antiga, "2 hours");

  const resultado = await conferir([recente, antiga]);

  expect(resultado.conferidos).toBe(1);
  expect(haPouco((await conferencia(antiga)).conferido_em)).toBe(true);
  expect(haPouco((await conferencia(recente)).conferido_em)).toBe(false);
});

test("o PNCP republicou depois da confirmação: confere de novo antes da hora, na frente da fila", async () => {
  const republicado = await criar("republicado", {
    link: BLL,
    prazoEmDias: 20,
  });
  const antiga = await criar("antiga-da-fila", { link: PCP, prazoEmDias: 1 });
  simularPaginas({
    [BLL]: pagina("bll-homologado"),
    [PCP]: pagina("pcp-recebendo-propostas"),
  });
  await conferir([republicado, antiga]);
  await conferidaHa(republicado, "10 minutes");
  await conferidaHa(antiga, "3 hours");
  await database.query({
    text: `UPDATE editais SET data_atualizacao_global = now() - interval '1 minute'
      WHERE numero_controle_pncp = $1;`,
    values: [republicado],
  });

  await conferir([republicado, antiga], { limite: 1 });

  expect(haPouco((await conferencia(republicado)).conferido_em)).toBe(true);
  expect(haPouco((await conferencia(antiga)).conferido_em)).toBe(false);
});

test("limite por rodada: confere os primeiros e devolve proximo até zerar restantes", async () => {
  const numeros = [
    await criar("um", { link: PCP }),
    await criar("dois", { link: PCP }),
    await criar("tres", { link: PCP }),
  ];
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  const primeiro = await conferir(numeros, { limite: 2 });
  expect(primeiro).toMatchObject({
    conferidos: 2,
    proximo: { continuar: true },
    restantes: 1,
  });

  const segundo = await conferir(numeros, {
    limite: 2,
    proximo: primeiro.proximo,
  });
  expect(segundo).toMatchObject({
    conferidos: 1,
    proximo: null,
    restantes: 0,
  });
});

test("quando nenhum edital é conferido no lote, proximo é null mesmo com restantes", async () => {
  const numeros = [
    await criar("pausado-1", { link: PCP }),
    await criar("pausado-2", { link: PCP }),
  ];
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas") });

  const resultado = await conferir(numeros, { limite: 0 });

  expect(resultado).toMatchObject({
    conferidos: 0,
    proximo: null,
    restantes: 2,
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
