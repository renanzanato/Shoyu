const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const origem = require("../../../../infra/origem.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/filtro.js");
const conferenciaNaOrigem = require("../../../../models/conferencia-na-origem.js");
const monitoramento = require("../../../../models/monitoramento.js");

// Issue #5: a janela no PNCP parece aberta, mas a plataforma onde o
// fornecedor manda a proposta já passou da recepção. Do começo ao fim: a
// rodada de conferência (com a página da BLL simulada), a busca e o
// detalhe do edital.

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-fase-na-origem-";
// Palavra que só existe nos editais deste teste.
const MARCA = "zzmarcafasenaorigem";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

// Os números das páginas da BLL, como o PNCP publica.
const NUMEROS = {
  "bll-homologado": { numeroCompra: "PE 093/2025", processo: "0534/2025" },
  "bll-habilitacao": { numeroCompra: "CE09/2026", processo: "089/2026" },
  "bll-suspenso": { numeroCompra: "007", processo: "065/2026" },
  "bll-recepcao-de-propostas": { numeroCompra: "040", processo: "176/2026" },
};

function pagina(nome) {
  return fs.readFileSync(
    path.join(__dirname, "../../../fixtures/origem", `${nome}.html`),
    "utf8",
  );
}

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

function linkDa(nome) {
  return `https://bllcompras.com/Process/ProcessView?param1=[gkz]${nome}`;
}

// Edital "Divulgada no PNCP", conferido no PNCP agora, com o prazo de
// proposta daqui a 20 dias. `fixture`: a página da BLL que ele aponta.
async function criar(nome, { fixture, link } = {}) {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + nome,
    objetoCompra: `OBJETO ${MARCA}`,
    modalidadeId: 6,
    modalidadeNome: "Pregão - Eletrônico",
    situacaoCompraId: 1,
    dataAberturaProposta: daquiADias(-5),
    dataEncerramentoProposta: daquiADias(20),
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    linkSistemaOrigem: link ?? linkDa(nome),
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
    ...(fixture ? NUMEROS[fixture] : {}),
  });

  return PREFIXO + nome;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

// porLink: { link: html | ErroDaOrigem }.
function simularPaginas(porLink) {
  jest.restoreAllMocks();

  return jest.spyOn(origem, "baixar").mockImplementation(async (url) => {
    const resposta = porLink[url];

    if (resposta instanceof Error) throw resposta;
    if (resposta === undefined) throw new Error(`não simulado: ${url}`);

    return { html: resposta, urlFinal: url };
  });
}

function conferir(numeros) {
  return conferenciaNaOrigem.conferir({
    numerosDeControle: numeros,
    pausaMs: 0,
    esperar: async () => {},
  });
}

// Como se a conferência tivesse sido feita há `intervalo`: a confirmação e
// a validade andam juntas para trás.
async function voltarNoTempo(numero, intervalo) {
  await database.query({
    text: `
      UPDATE conferencias_na_origem SET
        conferido_em = conferido_em - $2::interval,
        confirmado_em = confirmado_em - $2::interval,
        valido_ate = valido_ate - $2::interval
      FROM editais
      WHERE editais.id = conferencias_na_origem.edital_id
        AND editais.numero_controle_pncp = $1;
    `,
    values: [numero, intervalo],
  });
}

async function naBusca(numero) {
  const resultado = await filtro.buscar(filtro.validar({ palavra: MARCA }));

  return (
    resultado.editais.find((e) => e.numero_controle_pncp === numero) ?? null
  );
}

async function detalhe(numero) {
  const { rows } = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return edital.buscarPorId(rows[0].id);
}

describe("divergência: o PNCP diz divulgada e prazo no futuro, a BLL já passou da recepção", () => {
  test.each([
    ["bll-habilitacao", "HABILITAÇÃO"],
    ["bll-homologado", "HOMOLOGADO"],
  ])(
    "%s: sai da busca, e o detalhe diz a fonte, a fase e o horário",
    async (fixture, texto) => {
      const numero = await criar(fixture, { fixture });

      // Antes de conferir na origem, o PNCP garante: aparece.
      expect(await naBusca(numero)).not.toBeNull();

      simularPaginas({ [linkDa(fixture)]: pagina(fixture) });
      await conferir([numero]);

      expect(await naBusca(numero)).toBeNull();

      const aberto = await detalhe(numero);
      expect(aberto.elegibilidade).toMatchObject({
        status: "prazo_encerrado",
        fonte: { nome: "BLL Compras", link: linkDa(fixture) },
        trecho: texto,
        motivo: expect.stringMatching(
          new RegExp(
            `No BLL Compras, a fase é “${texto}”: não recebe mais propostas\\. Confirmado em \\d{2}/\\d{2}/\\d{4} às \\d{2}:\\d{2}\\.`,
          ),
        ),
        origem: { estado: "nao_aceitando", motivo: null },
      });
      expect(aberto.fase_na_origem).toMatchObject({
        estado: "nao_aceitando",
        fonte: { nome: "BLL Compras", link: linkDa(fixture) },
      });
    },
  );

  test("a consulta seguinte falha (timeout, limite, fora do ar): continua fora da busca", async () => {
    const numero = await criar("homologado-depois-falha", {
      fixture: "bll-homologado",
    });
    const link = linkDa("homologado-depois-falha");
    simularPaginas({ [link]: pagina("bll-homologado") });
    await conferir([numero]);
    await voltarNoTempo(numero, "2 days");

    for (const motivo of [
      "timeout",
      "limite_de_consulta",
      "link_indisponivel",
    ]) {
      simularPaginas({ [link]: new origem.ErroDaOrigem(motivo, motivo) });
      await voltarNoTempo(numero, "2 hours");
      await conferir([numero]);

      expect(await naBusca(numero)).toBeNull();
    }
  });

  test("a confirmação venceu (mais de 7 dias sem confirmar de novo): volta pelo PNCP, rotulado como não confirmado", async () => {
    const numero = await criar("homologado-vencido", {
      fixture: "bll-homologado",
    });
    simularPaginas({
      [linkDa("homologado-vencido")]: pagina("bll-homologado"),
    });
    await conferir([numero]);
    await voltarNoTempo(numero, "8 days");

    const encontrado = await naBusca(numero);

    expect(encontrado).not.toBeNull();
    expect(encontrado.elegibilidade).toBeNull();
    expect((await detalhe(numero)).fase_na_origem).toMatchObject({
      estado: "nao_confirmado",
      motivo: "confirmacao_vencida",
      descricao:
        "Fase na plataforma de origem não confirmada (BLL Compras): a última confirmação na plataforma venceu.",
    });
  });

  test("o PNCP republicou o edital depois da confirmação: a confirmação deixa de valer até conferir de novo", async () => {
    const numero = await criar("republicado", { fixture: "bll-homologado" });
    simularPaginas({ [linkDa("republicado")]: pagina("bll-homologado") });
    await conferir([numero]);
    await database.query({
      text: `UPDATE editais SET data_atualizacao_global = now() + interval '1 minute'
        WHERE numero_controle_pncp = $1;`,
      values: [numero],
    });

    expect((await detalhe(numero)).fase_na_origem).toMatchObject({
      estado: "nao_confirmado",
      motivo: "republicado_no_pncp",
    });
  });
});

test("suspenso na BLL: fora da busca por 3 horas; depois, decide o PNCP", async () => {
  const numero = await criar("suspenso", { fixture: "bll-suspenso" });
  simularPaginas({ [linkDa("suspenso")]: pagina("bll-suspenso") });
  await conferir([numero]);

  expect(await naBusca(numero)).toBeNull();
  expect((await detalhe(numero)).elegibilidade.status).toBe("suspensa");

  await voltarNoTempo(numero, "3 hours 1 minute");

  expect(await naBusca(numero)).not.toBeNull();
});

test("recepção de propostas na BLL: aparece, com a plataforma como fonte e o prazo dela", async () => {
  const numero = await criar("recepcao", {
    fixture: "bll-recepcao-de-propostas",
  });
  // O fixture fecha em 23/11/2027 12:00 (Brasília): só vale antes disso.
  const fixture = pagina("bll-recepcao-de-propostas").replace(
    'value="23/11/2027 12:00"',
    `value="${new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
      .toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
      .replace(",", "")}"`,
  );
  simularPaginas({ [linkDa("recepcao")]: fixture });
  await conferir([numero]);

  const encontrado = await naBusca(numero);

  expect(encontrado.elegibilidade).toMatchObject({
    status: "aberto",
    fonte: { nome: "BLL Compras" },
    origem: { estado: "aceitando" },
  });
  // O PNCP diz 20 dias; a plataforma, 10.
  const dias =
    (new Date(encontrado.data_encerramento_proposta) - Date.now()) /
    (24 * 60 * 60 * 1000);
  expect(dias).toBeGreaterThan(9.9);
  expect(dias).toBeLessThan(10.1);
});

test("página da BLL de outro processo: nada confirmado, decide o PNCP", async () => {
  const numero = await criar("outro-processo", { fixture: "bll-suspenso" });
  simularPaginas({ [linkDa("outro-processo")]: pagina("bll-homologado") });
  await conferir([numero]);

  expect(await naBusca(numero)).not.toBeNull();
  expect((await detalhe(numero)).fase_na_origem).toMatchObject({
    estado: "nao_confirmado",
    motivo: "pagina_de_outro_processo",
  });
});

test("Compras.gov.br: sem integração, aparece pelo PNCP e o detalhe diz que a fase não foi confirmada", async () => {
  const numero = await criar("compras-gov", { link: COMPRAS_GOV });
  const baixar = simularPaginas({});

  await conferir([numero]);

  expect(baixar).not.toHaveBeenCalled();
  expect(await naBusca(numero)).not.toBeNull();
  expect((await detalhe(numero)).fase_na_origem).toEqual({
    estado: "nao_confirmado",
    descricao:
      "Fase na plataforma de origem não confirmada (Compras.gov.br): o Shoyu ainda não lê a fase nesta plataforma.",
    fonte: null,
    confirmadoEm: null,
    motivo: "sem_integracao",
  });
});

test("o status conta a divergência e os motivos de não confirmação, por plataforma", async () => {
  const daBll = async () =>
    (await monitoramento.confirmacoesNaOrigem()).find(
      (linha) => linha.plataforma === "bll",
    ) ?? { divergencias: 0, naoAceitando: 0, motivos24h: {} };
  const antes = await daBll();
  const divergente = await criar("contagem-divergente", {
    fixture: "bll-habilitacao",
  });
  const fora = await criar("contagem-timeout", { fixture: "bll-homologado" });
  simularPaginas({
    [linkDa("contagem-divergente")]: pagina("bll-habilitacao"),
    [linkDa("contagem-timeout")]: new origem.ErroDaOrigem("timeout", "timeout"),
  });

  await conferir([divergente, fora]);

  const depois = await daBll();
  expect(depois.divergencias).toBe(antes.divergencias + 1);
  expect(depois.naoAceitando).toBe(antes.naoAceitando + 1);
  expect(depois.motivos24h.timeout).toBe((antes.motivos24h.timeout ?? 0) + 1);
});
