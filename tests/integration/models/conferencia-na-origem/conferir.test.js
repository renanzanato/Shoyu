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

function falha(motivo, mensagem = `falhou: ${motivo}`, status = null) {
  return Object.assign(new Error(mensagem), {
    name: "ErroDaOrigem",
    motivo,
    status,
  });
}

function conferir(numeros, opcoes = {}) {
  return conferenciaNaOrigem.conferir({
    numerosDeControle: numeros,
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

test("lê o novo selo do Portal e guarda a confirmação com o processo correspondente", async () => {
  const numero = await criar("pcp-atual", {
    link: PCP,
    numeros: { numeroCompra: "CPMP 2/2026", processo: "2/2026" },
  });
  simularPaginas({ [PCP]: pagina("pcp-recebendo-propostas-atual") });

  const resultado = await conferir([numero]);

  expect(resultado.estados).toEqual({ aceitando: 1 });
  expect(await conferencia(numero)).toMatchObject({
    estado: "aceitando",
    fase: "aberta",
    texto: "Recebendo propostas",
    encerramento: new Date("2027-02-26T11:59:00Z"),
  });
});

test("confere breadcrumb do Portal com numeroCompra sem ano usando anoCompra", async () => {
  const numero = await criar("pcp-breadcrumb", {
    link: PCP,
    numeros: { numeroCompra: "CPMP 2", processo: null },
  });
  const html = pagina("pcp-recebendo-propostas-atual")
    .replace(
      /<nav aria-label="Breadcrumb">[\s\S]*?<\/nav>/,
      '<nav aria-label="Breadcrumb"><ol><li><span>Nº do Processo: 2/2026</span></li></ol></nav>',
    )
    .replace(
      /<div class="flex flex-col gap-1">\s*<span>Nº do Processo:<\/span>\s*<span>2\/2026<\/span>\s*<\/div>/,
      "",
    );
  simularPaginas({ [PCP]: html });

  const resultado = await conferir([numero]);

  expect(resultado.estados).toEqual({ aceitando: 1 });
  expect(await conferencia(numero)).toMatchObject({
    estado: "aceitando",
    tentativa_resultado: "confirmado",
  });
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

test("confere em paralelo entre portais sem exceder os limites de concorrência", async () => {
  const links = [
    ...Array.from({ length: 4 }, (_, i) => [
      `pcp-${i}`,
      `${PCP}?item=${i}`,
      "portal_de_compras_publicas",
    ]),
    ...Array.from({ length: 4 }, (_, i) => [`bll-${i}`, `${BLL}-${i}`, "bll"]),
    ...Array.from({ length: 4 }, (_, i) => [
      `bnc-${i}`,
      `https://bnccompras.com/Process/ProcessView?param1=bnc-${i}`,
      "bnc",
    ]),
  ];
  const numeros = await Promise.all(
    links.map(([nome, link]) => criar(nome, { link })),
  );
  const ativas = new Map();
  const maximas = new Map();
  let ativasNoTotal = 0;
  let maximaNoTotal = 0;

  jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    const plataforma = url.includes("portaldecompraspublicas")
      ? "portal_de_compras_publicas"
      : url.includes("bnccompras")
        ? "bnc"
        : "bll";
    const ativasAgora = (ativas.get(plataforma) ?? 0) + 1;

    ativas.set(plataforma, ativasAgora);
    maximas.set(
      plataforma,
      Math.max(maximas.get(plataforma) ?? 0, ativasAgora),
    );
    ativasNoTotal++;
    maximaNoTotal = Math.max(maximaNoTotal, ativasNoTotal);
    await new Promise((resolver) => setTimeout(resolver, 20));
    ativas.set(plataforma, ativas.get(plataforma) - 1);
    ativasNoTotal--;

    return {
      html:
        plataforma === "portal_de_compras_publicas"
          ? pagina("pcp-recebendo-propostas")
          : pagina("bll-homologado"),
      urlFinal: url,
    };
  });

  const resultado = await conferenciaNaOrigem.conferir({
    numerosDeControle: numeros,
    limite: 12,
  });

  expect(resultado.conferidos).toBe(12);
  expect(maximas.get("portal_de_compras_publicas")).toBe(4);
  expect(maximas.get("bll")).toBe(4);
  expect(maximas.get("bnc")).toBe(4);
  expect(maximaNoTotal).toBeLessThanOrEqual(12);
  expect(maximaNoTotal).toBeGreaterThan(4);
}, 15000);

test("agrega estados e motivos corretamente quando as respostas chegam fora de ordem", async () => {
  const links = [
    ["pcp-fora-de-ordem", PCP, "pcp-recebendo-propostas"],
    ["bll-fora-de-ordem", BLL, "bll-homologado"],
    [
      "bnc-fora-de-ordem",
      "https://bnccompras.com/Process/ProcessView?param1=fora-de-ordem",
      "pagina-inexistente",
    ],
  ];
  const numeros = await Promise.all(
    links.map(([nome, link]) => criar(nome, { link })),
  );
  const demora = new Map([
    [PCP, 30],
    [BLL, 20],
    ["https://bnccompras.com/Process/ProcessView?param1=fora-de-ordem", 1],
  ]);
  jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    await new Promise((resolver) => setTimeout(resolver, demora.get(url)));
    if (url.includes("bnccompras")) {
      return { html: "<html>sem selo conhecido</html>", urlFinal: url };
    }

    return {
      html: pagina(url === PCP ? "pcp-recebendo-propostas" : "bll-homologado"),
      urlFinal: url,
    };
  });

  const resultado = await conferenciaNaOrigem.conferir({
    numerosDeControle: numeros,
    limite: 3,
  });

  expect(resultado).toMatchObject({
    conferidos: 3,
    estados: { aceitando: 1, nao_aceitando: 1, nao_confirmado: 1 },
    motivos: { formato_desconhecido: 1 },
    adiados: 0,
    restantes: 0,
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

test("freio por 429 limita a BLL sem impedir PCP e BNC na mesma rodada", async () => {
  const linksBll = Array.from({ length: 5 }, (_, i) =>
    BLL.replace("abc", `fila-${i}`),
  );
  const linksBnc = [
    "https://bnccompras.com/Process/ProcessView?param1=freio-1",
    "https://bnccompras.com/Process/ProcessView?param1=freio-2",
  ];
  const numeros = await Promise.all([
    ...linksBll.map((link, i) =>
      criar(`freio-bll-${i}`, { link, prazoEmDias: i + 1 }),
    ),
    criar("freio-pcp", { link: PCP, prazoEmDias: 8 }),
    ...linksBnc.map((link, i) =>
      criar(`freio-bnc-${i}`, { link, prazoEmDias: i + 9 }),
    ),
  ]);
  const bloqueado = new Error("A plataforma pediu para esperar");
  Object.assign(bloqueado, {
    name: "ErroDaOrigem",
    motivo: "limite_de_consulta",
    status: 429,
  });
  const chamadas = [];
  jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    chamadas.push(url);
    if (url === linksBll[0]) throw bloqueado;

    return {
      html: url.includes("portaldecompraspublicas")
        ? pagina("pcp-recebendo-propostas")
        : pagina("bll-homologado"),
      urlFinal: url,
    };
  });

  const resultado = await conferir(numeros);

  expect(resultado).toMatchObject({
    conferidos: 7,
    estados: { nao_confirmado: 1, nao_aceitando: 5, aceitando: 1 },
    motivos: { limite_de_consulta: 1 },
    adiados: 1,
    proximo: { continuar: true },
    restantes: 1,
  });
  expect(chamadas.filter((url) => url.includes("bllcompras.com"))).toHaveLength(
    4,
  );
  expect(chamadas.some((url) => url.includes("bnccompras.com"))).toBe(true);
  expect(chamadas.some((url) => url.includes("portaldecompraspublicas"))).toBe(
    true,
  );
  expect(await conferencia(numeros[4])).toBeNull();
});

test("freio após três erros 5xx seguidos deixa a fila do portal para a próxima rodada", async () => {
  const linksBll = Array.from({ length: 5 }, (_, i) =>
    BLL.replace("abc", `5xx-${i}`),
  );
  const bnc = "https://bnccompras.com/Process/ProcessView?param1=5xx-isolado";
  const numeros = await Promise.all([
    ...linksBll.map((link, i) =>
      criar(`5xx-bll-${i}`, { link, prazoEmDias: i + 1 }),
    ),
    criar("5xx-pcp", { link: PCP, prazoEmDias: 8 }),
    criar("5xx-bnc", { link: bnc, prazoEmDias: 9 }),
  ]);
  const chamadas = [];
  jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    chamadas.push(url);
    if (url.includes("bllcompras.com")) {
      throw falha(
        "link_indisponivel",
        "A plataforma respondeu com status 503",
        503,
      );
    }

    return {
      html: url.includes("portaldecompraspublicas")
        ? pagina("pcp-recebendo-propostas")
        : pagina("bll-homologado"),
      urlFinal: url,
    };
  });

  const resultado = await conferir(numeros);

  expect(resultado).toMatchObject({
    conferidos: 6,
    estados: { nao_confirmado: 4, nao_aceitando: 1, aceitando: 1 },
    motivos: { link_indisponivel: 4 },
    adiados: 1,
    proximo: { continuar: true },
    restantes: 1,
  });
  expect(chamadas.filter((url) => url.includes("bllcompras.com"))).toHaveLength(
    4,
  );
  expect(chamadas).toContain(bnc);
  expect(chamadas).toContain(PCP);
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
