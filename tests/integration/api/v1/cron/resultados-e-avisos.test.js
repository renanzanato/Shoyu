import database from "infra/database.js";
import edital from "models/edital.js";
import empresaModel from "models/empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import cron from "pages/api/v1/cron/index.js";
import rotaDoFunil from "pages/api/v1/minha-empresa/funil/index.js";
import itemDoFunil from "pages/api/v1/minha-empresa/funil/[id].js";
import detalheDoEdital from "pages/api/v1/editais/[id]/index.js";
import rotaDosAvisos from "pages/api/v1/minha-empresa/avisos/index.js";
import avisoLido from "pages/api/v1/minha-empresa/avisos/[id].js";
import { chamar } from "tests/rota.js";
import { empresaDaReceita } from "tests/empresa-da-receita.js";
import {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} from "tests/integration/pncp-simulado.js";

import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";
import resultadoReal from "tests/fixtures/pncp/resultados-46634044000174-2024-166-item-1.json";

// O resultado pelo PNCP move o Funil (issue #68): o cron, no modo
// "resultados", consulta no PNCP o resultado de cada item dos editais que
// estão no Funil de alguma empresa, e o que mudou se vê pelas rotas do
// Funil e dos avisos. O PNCP é simulado no fetch; o cliente real roda
// inteiro. No modo "avisos", o e-mail sai pelo provedor simulado no fetch:
// nenhum teste manda e-mail de verdade.

const SEGREDO = "segredo-de-teste-resultados";
const EMPRESA = "26546841000192";
const ORGAO = "00000000000353";
const ANO = 2026;
const SEQUENCIAL = 71;
const COMPRA = `${ORGAO}-1-0000${SEQUENCIAL}/${ANO}`;
const FONTE = `https://pncp.gov.br/app/editais/${ORGAO}/${ANO}/${SEQUENCIAL}`;
const TELEFONES = ["+5500000000861", "+5500000000862"];
const CONCORRENTE = "18975503000148";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = ANY($1) OR google_id = $2;",
    values: [TELEFONES, "google-teste-resultados"],
  });
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [`${ORGAO}-%`],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [`${ORGAO}-%`],
  });
}

const VARIAVEIS = [
  "CRON_SECRET",
  "RESEND_API_KEY",
  "EMAIL_REMETENTE",
  "SHOYU_URL",
];
let ambienteDeAntes;

beforeEach(async () => {
  ambienteDeAntes = Object.fromEntries(
    VARIAVEIS.map((nome) => [nome, process.env[nome]]),
  );
  process.env.CRON_SECRET = SEGREDO;
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_REMETENTE;
  await limpar();
});

afterEach(async () => {
  jest.restoreAllMocks();
  for (const [nome, valor] of Object.entries(ambienteDeAntes)) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
  await limpar();
});

async function criarEdital({ sequencial = SEQUENCIAL } = {}) {
  const numero = `${ORGAO}-1-0000${sequencial}/${ANO}`;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Locação de banheiros químicos",
    modalidadeId: 6,
    dataPublicacaoPncp: "2026-10-01T10:00:00",
    dataEncerramentoProposta: "2026-10-20T10:00:00",
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    anoCompra: ANO,
    sequencialCompra: sequencial,
    orgaoEntidade: { cnpj: ORGAO, razaoSocial: "MUNICIPIO DE TESTE" },
  });

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return resultado.rows[0].id;
}

const GOOGLE_ID = "google-teste-resultados";
const EMAIL = "pessoa@exemplo.com.br";

// Pelo WhatsApp (sem e-mail) ou, com `google`, pelo Google (com e-mail).
async function entrar(telefone = TELEFONES[0], { google = false } = {}) {
  const conta = google
    ? await usuario.entrarComGoogle({
        googleId: GOOGLE_ID,
        email: EMAIL,
        nome: "Pessoa de Teste",
      })
    : await usuario.entrarComTelefone(telefone);
  const { token } = await sessao.criar(conta.id);

  await empresaModel.salvar(await empresaDaReceita(ativa));
  await empresaDoUsuario.confirmar(conta.id, EMPRESA);

  return { conta, cookies: { shoyu_sessao: token } };
}

function mover(cookies, id, etapa) {
  return chamar(itemDoFunil, {
    metodo: "PUT",
    cookies,
    query: { id },
    body: { etapa },
  });
}

async function itemNoFunil(cookies, editalId) {
  const { corpo } = await chamar(rotaDoFunil, { cookies });

  return corpo.itens.find(({ edital_id }) => edital_id === editalId);
}

function rodarCron(consulta = {}) {
  return chamar(cron, {
    headers: { authorization: `Bearer ${SEGREDO}` },
    query: { modo: "resultados", ...consulta },
  });
}

// O item como vem de /itens (a lista da compra).
function item(numeroItem, campos = {}) {
  return {
    numeroItem,
    descricao: `Item ${numeroItem}`,
    situacaoCompraItem: 2,
    situacaoCompraItemNome: "Homologado",
    temResultado: true,
    ...campos,
  };
}

// O resultado como vem de /itens/{n}/resultados, a partir de uma resposta
// real do PNCP.
function resultado(numeroItem, niFornecedor, campos = {}) {
  return {
    ...resultadoReal[0],
    numeroItem,
    niFornecedor,
    nomeRazaoSocialFornecedor:
      niFornecedor === EMPRESA ? "EMPRESA DO TESTE" : "CONCORRENTE LTDA",
    numeroControlePNCPCompra: COMPRA,
    ...campos,
  };
}

// O PNCP com estes itens e estes resultados por item ({ [n]: [...] }).
// Chamado de novo no mesmo teste, troca o PNCP da rodada anterior.
function simularPncp(itens, resultados) {
  jest.restoreAllMocks();
  injetarRelogioDoPncp();

  return simularFetchDoPncp({
    itens: itens,
    resultadosDoItem: ({ numeroItem }) =>
      resultados[numeroItem]
        ? resultados[numeroItem]
        : { status: 204, body: undefined },
  });
}

test("resultado publicado com um item da empresa: vai para Resultado, ganhou, com a fonte", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "proposta_enviada");
  simularPncp([item(1), item(2)], {
    1: [resultado(1, EMPRESA)],
    2: [resultado(2, CONCORRENTE)],
  });

  const resposta = await rodarCron();

  expect(resposta.status).toBe(200);
  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "resultado",
    movido_por: "shoyu",
    fonte: FONTE,
    resultado: "ganhou",
    resultado_fonte: FONTE,
    divergente: false,
  });
});

test("nenhum item é da empresa: vai para Resultado, perdeu", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "habilitacao");
  simularPncp([item(1)], { 1: [resultado(1, CONCORRENTE)] });

  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "resultado",
    movido_por: "shoyu",
    resultado: "perdeu",
    resultado_fonte: FONTE,
  });
});

test("resultado só parcial não move, e o edital é consultado de novo na próxima rodada", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "disputa");
  const pncp = simularPncp(
    [item(1), item(2, { situacaoCompraItem: 1, temResultado: false })],
    { 1: [resultado(1, EMPRESA)] },
  );

  const resposta = await rodarCron();

  expect(resposta.corpo).toMatchObject({ conferidos: 1, completos: 0 });
  expect(
    pncp.porRota.resultadosDoItem.map(({ numeroItem }) => numeroItem),
  ).toEqual([1]);
  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "disputa",
    movido_por: "pessoa",
    resultado: null,
  });

  // Na rodada seguinte (uma hora depois), sai o resto.
  await database.query({
    text: "UPDATE editais SET resultados_conferidos_em = now() - interval '1 hour' WHERE id = $1;",
    values: [editalId],
  });
  simularPncp([item(1), item(2)], {
    1: [resultado(1, EMPRESA)],
    2: [resultado(2, CONCORRENTE)],
  });
  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "resultado",
    resultado: "ganhou",
  });
});

test("edital fora do Funil, em Analisando ou Descartado não gera chamada ao PNCP", async () => {
  await criarEdital();
  const analisando = await criarEdital({ sequencial: 72 });
  const descartado = await criarEdital({ sequencial: 73 });
  const { cookies } = await entrar();
  await mover(cookies, analisando, "analisando");
  await mover(cookies, descartado, "descartado");
  const pncp = simularPncp([item(1)], { 1: [resultado(1, EMPRESA)] });

  const resposta = await rodarCron();

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toMatchObject({ conferidos: 0, restantes: 0 });
  expect(pncp.chamadas).toEqual([]);
});

test("a pessoa tirou o edital de Resultado: o Shoyu não sobrescreve, e a divergência aparece com a fonte", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "proposta_enviada");
  simularPncp([item(1)], { 1: [resultado(1, CONCORRENTE)] });
  await rodarCron();

  // Houve recurso: a pessoa volta o edital para Habilitação.
  await mover(cookies, editalId, "habilitacao");
  await database.query({
    text: "UPDATE editais SET resultados_conferidos_em = now() - interval '1 hour' WHERE id = $1;",
    values: [editalId],
  });
  simularPncp([item(1)], { 1: [resultado(1, CONCORRENTE)] });
  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "habilitacao",
    movido_por: "pessoa",
    fonte: null,
    resultado: "perdeu",
    resultado_fonte: FONTE,
    divergente: true,
  });
});

test("a pessoa já tinha posto em Resultado: ganha a marcação e a fonte, sem mudar quem moveu", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "resultado");
  simularPncp([item(1)], { 1: [resultado(1, EMPRESA)] });

  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "resultado",
    movido_por: "pessoa",
    resultado: "ganhou",
    resultado_fonte: FONTE,
    divergente: false,
  });
});

test("resultado cancelado no PNCP não conta como vencedor", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "disputa");
  simularPncp([item(1)], {
    1: [
      resultado(1, EMPRESA, {
        situacaoCompraItemResultadoId: 2,
        situacaoCompraItemResultadoNome: "Cancelado",
        dataCancelamento: "2026-11-20",
        motivoCancelamento: "Recurso provido",
      }),
    ],
  });

  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "disputa",
    resultado: null,
  });
});

test("contrato com o CNPJ da empresa só conta com o resultado completo: parcial não move", async () => {
  const editalId = await criarEdital();
  const { cookies } = await entrar();
  await mover(cookies, editalId, "habilitacao");
  await database.query({
    text: `
      INSERT INTO atos_da_compra (numero_controle_pncp, numero_controle_pncp_compra, tipo, data_assinatura, dados_pncp)
      VALUES ($1, $2, 'contrato', '2026-11-25', $3);
    `,
    values: [
      `${ORGAO}-2-000009/2026`,
      COMPRA,
      JSON.stringify({ niFornecedor: EMPRESA }),
    ],
  });
  simularPncp(
    [item(1), item(2, { situacaoCompraItem: 1, temResultado: false })],
    { 1: [resultado(1, CONCORRENTE)] },
  );

  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "habilitacao",
    resultado: null,
  });

  // Na rodada seguinte, o resultado fica completo: o contrato decide.
  await database.query({
    text: "UPDATE editais SET resultados_conferidos_em = now() - interval '1 hour' WHERE id = $1;",
    values: [editalId],
  });
  simularPncp([item(1), item(2)], {
    1: [resultado(1, CONCORRENTE)],
    2: [resultado(2, CONCORRENTE)],
  });
  await rodarCron();

  expect(await itemNoFunil(cookies, editalId)).toMatchObject({
    etapa: "resultado",
    movido_por: "shoyu",
    resultado: "ganhou",
    fonte: `https://pncp.gov.br/app/contratos/${ORGAO}/2026/9`,
  });
});

test("a página do edital mostra o resultado de cada item, cancelado inclusive, com o link do PNCP", async () => {
  const editalId = await criarEdital();
  await edital.hidratarDetalhes(COMPRA, {
    itens: [
      { numeroItem: 1, descricao: "Banheiro químico standard", quantidade: 56 },
      { numeroItem: 2, descricao: "Banheiro químico PNE", quantidade: 16 },
    ],
    arquivos: [],
  });
  const { cookies } = await entrar();
  await mover(cookies, editalId, "proposta_enviada");
  simularPncp([item(1), item(2)], {
    1: [resultado(1, CONCORRENTE)],
    2: [
      resultado(2, EMPRESA, {
        situacaoCompraItemResultadoId: 2,
        situacaoCompraItemResultadoNome: "Cancelado",
        dataCancelamento: "2026-11-20",
      }),
    ],
  });
  await rodarCron();

  const { corpo } = await chamar(detalheDoEdital, { query: { id: editalId } });

  expect(corpo.link_pncp).toBe(FONTE);
  expect(corpo.itens.map(({ resultados }) => resultados)).toEqual([
    [
      {
        fornecedor: "CONCORRENTE LTDA",
        ni_fornecedor: CONCORRENTE,
        quantidade_homologada: 56,
        valor_unitario_homologado: 144,
        valor_total_homologado: 8064,
        situacao: "informado",
        data_resultado: "2024-08-28",
      },
    ],
    [
      expect.objectContaining({
        fornecedor: "EMPRESA DO TESTE",
        situacao: "cancelado",
      }),
    ],
  ]);
});

describe("avisos no painel", () => {
  async function avisosDe(cookies) {
    return chamar(rotaDosAvisos, { cookies });
  }

  test("o resultado gera um aviso, com a contagem de não lidos, e nunca um segundo", async () => {
    const editalId = await criarEdital();
    const { cookies } = await entrar();
    await mover(cookies, editalId, "proposta_enviada");
    simularPncp([item(1)], { 1: [resultado(1, EMPRESA)] });

    await rodarCron();
    // Outra rodada, com o mesmo resultado: nada novo.
    await database.query({
      text: "UPDATE editais SET resultados_conferidos_em = NULL, resultados_completos_em = NULL WHERE id = $1;",
      values: [editalId],
    });
    simularPncp([item(1)], { 1: [resultado(1, EMPRESA)] });
    await rodarCron();

    const resposta = await avisosDe(cookies);
    expect(resposta.status).toBe(200);
    expect(resposta.corpo.nao_lidos).toBe(1);
    expect(resposta.corpo.avisos).toEqual([
      expect.objectContaining({
        tipo: "resultado",
        edital_id: editalId,
        objeto_compra: "Locação de banheiros químicos",
        resultado: "ganhou",
        fonte: FONTE,
        movido: true,
        lido: false,
      }),
    ]);
  });

  test("marcar como lido some com a contagem; só o Usuário da empresa vê", async () => {
    const editalId = await criarEdital();
    const maria = await entrar();
    const joao = await entrar(TELEFONES[1]);
    await mover(maria.cookies, editalId, "disputa");
    simularPncp([item(1)], { 1: [resultado(1, CONCORRENTE)] });
    await rodarCron();

    const [aviso] = (await avisosDe(maria.cookies)).corpo.avisos;

    // João não vê o aviso de Maria, nem marca como lido.
    expect((await avisosDe(joao.cookies)).corpo).toEqual({
      avisos: [],
      nao_lidos: 0,
    });
    const deOutro = await chamar(avisoLido, {
      metodo: "PATCH",
      cookies: joao.cookies,
      query: { id: aviso.id },
      body: { lido: true },
    });
    expect(deOutro.status).toBe(404);

    const lido = await chamar(avisoLido, {
      metodo: "PATCH",
      cookies: maria.cookies,
      query: { id: aviso.id },
      body: { lido: true },
    });
    expect(lido.status).toBe(200);
    expect(lido.corpo).toMatchObject({ id: aviso.id, lido: true });
    expect((await avisosDe(maria.cookies)).corpo.nao_lidos).toBe(0);
  });

  test("sem login: 401; sem empresa escolhida: 409", async () => {
    expect((await avisosDe({})).status).toBe(401);

    const conta = await usuario.entrarComTelefone(TELEFONES[1]);
    const { token } = await sessao.criar(conta.id);
    expect((await avisosDe({ shoyu_sessao: token })).status).toBe(409);
  });
});

describe("aviso por e-mail", () => {
  const SHOYU_URL = "https://shoyu.exemplo.com.br";

  function configurarProvedor() {
    process.env.RESEND_API_KEY = "chave-de-teste";
    process.env.EMAIL_REMETENTE = "Shoyu <avisos@exemplo.com.br>";
    process.env.SHOYU_URL = SHOYU_URL;
  }

  // O provedor de e-mail, simulado no fetch: guarda cada envio e responde
  // com os status da lista (o último se repete).
  function simularProvedor(statuses = [200]) {
    const envios = [];
    const original = globalThis.fetch;

    jest.spyOn(global, "fetch").mockImplementation(async (url, opcoes) => {
      if (!String(url).startsWith("https://api.resend.com/")) {
        return original(url, opcoes);
      }

      envios.push({
        url: String(url),
        cabecalhos: opcoes.headers,
        corpo: JSON.parse(opcoes.body),
      });
      const status = statuses[Math.min(envios.length, statuses.length) - 1];

      return { ok: status < 300, status, json: async () => ({ id: "x" }) };
    });

    return envios;
  }

  async function comAvisoDoResultado(opcoesDeEntrada) {
    const editalId = await criarEdital();
    const { cookies } = await entrar(TELEFONES[0], opcoesDeEntrada);
    await mover(cookies, editalId, "proposta_enviada");
    simularPncp([item(1)], { 1: [resultado(1, EMPRESA)] });
    await rodarCron();
    jest.restoreAllMocks();

    return { cookies, editalId };
  }

  function enviarAvisos() {
    return rodarCron({ modo: "avisos" });
  }

  test("o Usuário com e-mail recebe um e-mail com o link do aviso, e só um", async () => {
    const { cookies } = await comAvisoDoResultado({ google: true });
    configurarProvedor();
    const envios = simularProvedor();

    const primeira = await enviarAvisos();
    const segunda = await enviarAvisos();

    expect(primeira.status).toBe(200);
    expect(primeira.corpo).toMatchObject({ enviados: 1, restantes: 0 });
    expect(segunda.corpo).toMatchObject({ enviados: 0 });
    expect(envios).toHaveLength(1);

    const [aviso] = (await chamar(rotaDosAvisos, { cookies })).corpo.avisos;
    expect(envios[0].corpo).toMatchObject({
      from: "Shoyu <avisos@exemplo.com.br>",
      to: [EMAIL],
      subject: "Resultado no PNCP: a sua empresa ganhou",
    });
    expect(envios[0].corpo.text).toContain(
      `${SHOYU_URL}/app#aviso-${aviso.id}`,
    );
    expect(envios[0].corpo.text).toContain(FONTE);
    expect(envios[0].cabecalhos["idempotency-key"]).toBe(`aviso-${aviso.id}`);
  });

  test("falha no envio é tentada de novo, com a mesma chave, sem duplicar", async () => {
    await comAvisoDoResultado({ google: true });
    configurarProvedor();
    const envios = simularProvedor([500, 200]);

    expect((await enviarAvisos()).corpo).toMatchObject({
      enviados: 0,
      falhas: 1,
    });
    expect((await enviarAvisos()).corpo).toMatchObject({
      enviados: 1,
      falhas: 0,
    });
    expect((await enviarAvisos()).corpo).toMatchObject({ enviados: 0 });

    expect(envios).toHaveLength(2);
    expect(envios[1].cabecalhos["idempotency-key"]).toBe(
      envios[0].cabecalhos["idempotency-key"],
    );
  });

  test("sem o provedor configurado, nada quebra e o aviso fica no painel", async () => {
    const { cookies } = await comAvisoDoResultado({ google: true });
    const envios = simularProvedor();

    const resposta = await enviarAvisos();

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({ enviados: 0, sem_provedor: true });
    expect(envios).toEqual([]);
    expect((await chamar(rotaDosAvisos, { cookies })).corpo.nao_lidos).toBe(1);
  });

  test("depois de trocar de empresa ou deixar de acompanhar, o aviso da anterior não sai por e-mail", async () => {
    const { conta } = await entrarComAvisoDaAnterior();
    configurarProvedor();
    const envios = simularProvedor();

    expect((await enviarAvisos()).corpo).toMatchObject({
      enviados: 0,
      restantes: 0,
    });

    await empresaDoUsuario.sair(conta.id);

    expect((await enviarAvisos()).corpo).toMatchObject({
      enviados: 0,
      restantes: 0,
    });
    expect(envios).toEqual([]);
  });

  async function entrarComAvisoDaAnterior() {
    await comAvisoDoResultado({ google: true });
    const { conta } = await entrar(TELEFONES[0], { google: true });
    await empresaModel.salvar(await empresaDaReceita(baixada));
    await empresaDoUsuario.confirmar(conta.id, baixada.cnpj);

    return { conta };
  }

  test("Usuário sem e-mail não gera tentativa", async () => {
    await comAvisoDoResultado();
    configurarProvedor();
    const envios = simularProvedor();

    expect((await enviarAvisos()).corpo).toMatchObject({
      enviados: 0,
      falhas: 0,
      restantes: 0,
    });
    expect(envios).toEqual([]);
  });
});
