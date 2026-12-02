import crypto from "node:crypto";
import database from "infra/database.js";
import edital from "models/edital.js";
import ia from "infra/ia.js";
import avisosModel from "models/avisos.js";
import acoesModel from "models/acoes-na-plataforma.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import rotaDosAvisos from "pages/api/v1/minha-empresa/avisos/index.js";
import pendencia from "pages/api/v1/minha-empresa/pendencias/[id].js";
import cron from "pages/api/v1/cron/index.js";
import credencial from "pages/api/v1/minha-empresa/credencial.js";
import sessaoNaPlataforma from "pages/api/v1/minha-empresa/sessao-na-plataforma.js";
import rotaDoFunil from "pages/api/v1/minha-empresa/funil/index.js";
import itemDoFunil from "pages/api/v1/minha-empresa/funil/[id].js";
import acoesNaPlataforma from "pages/api/v1/minha-empresa/acoes-na-plataforma/index.js";
import sessaoPublicaDoEdital from "pages/api/v1/minha-empresa/sessao-publica/[edital_id].js";
import { chamar } from "tests/rota.js";
import { urlDeTeste } from "tests/ambiente.js";
import { usarSessaoSimulada } from "tests/integration/sessao-simulada.js";

// O Shoyu acompanha a sessão pública (issue #70, ADR 0003): logado como a
// empresa, lê a fase e o chat de cada edital do Funil em que ela participa
// (#84). Num Chromium de verdade contra o Compras.gov.br de mentira
// (tests/integration/plataforma-simulada.js): o cron, no modo
// "sessao-publica", lê; as rotas mostram o que ele viu.
jest.setTimeout(90_000);

const sim = usarSessaoSimulada({
  telefones: ["+5500000000701", "+5500000000702"],
  rotas: { credencial, sessaoNaPlataforma },
});

const ORGAO = "00000000000701";
// O número da compra no Compras.gov.br: UASG, modalidade, número e ano.
const COMPRA = "15800105900012026";
const LINK = `https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=${COMPRA}`;

async function limparEditais() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [`${ORGAO}-%`],
  });
}

beforeEach(limparEditais);
afterEach(async () => {
  delete process.env.CRON_SECRET;
  await limparEditais();
});

async function criarEdital({ sequencial = 1, link = LINK } = {}) {
  const numero = `${ORGAO}-1-00000${sequencial}/2026`;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Aquisição de papel A4",
    modalidadeId: 6,
    dataPublicacaoPncp: "2026-11-01T10:00:00",
    dataEncerramentoProposta: "2026-11-20T10:00:00",
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    anoCompra: 2026,
    sequencialCompra: sequencial,
    linkSistemaOrigem: link,
    orgaoEntidade: { cnpj: ORGAO, razaoSocial: "MUNICIPIO DE TESTE" },
  });

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return resultado.rows[0].id;
}

// A pessoa entrou no Shoyu, o Shoyu entrou no Compras.gov.br, e o edital
// está no Funil na etapa dada.
async function preparar({ etapa = "proposta_enviada" } = {}) {
  const { conta, cookies } = await sim.entrarNoShoyu();
  await sim.primeiraEntrada(cookies);
  const editalId = await criarEdital();
  await chamar(itemDoFunil, {
    metodo: "PUT",
    cookies,
    query: { id: editalId },
    body: { etapa },
  });
  const compra = sim.plataforma.abrirCompra(COMPRA, {
    participantes: [sim.CNPJ],
  });

  return { conta, cookies, editalId, compra };
}

async function lerASessaoPublica() {
  process.env.CRON_SECRET = "segredo-do-teste-70";
  const rodada = await chamar(cron, {
    headers: { authorization: "Bearer segredo-do-teste-70" },
    query: { modo: "sessao-publica" },
  });
  expect(rodada.status).toBe(200);

  return rodada.corpo;
}

// A rodada seguinte do cron, 5 minutos depois: a empresa lida agora há
// pouco fica para depois (models/sessao-publica.js).
async function esperarAProximaRodada() {
  await database.query(
    "UPDATE sessoes_na_plataforma SET sessao_publica_lida_em = now() - interval '5 minutes';",
  );
}

async function itemNoFunil(cookies, editalId) {
  const { corpo } = await chamar(rotaDoFunil, { cookies });

  return corpo.itens.find((item) => item.edital_id === editalId);
}

describe("a fase da sessão move o Funil (#84)", () => {
  test("a abertura da disputa leva o edital a Disputa, com a fonte", async () => {
    const { cookies, editalId, compra } = await preparar();
    compra.fase = "Em disputa";

    await lerASessaoPublica();

    expect(await itemNoFunil(cookies, editalId)).toMatchObject({
      etapa: "disputa",
      movido_por: "shoyu",
      fonte: LINK,
    });
  });

  test("a fase de habilitação leva o edital a Habilitação", async () => {
    const { cookies, editalId, compra } = await preparar({ etapa: "disputa" });
    compra.fase = "Em habilitação";

    await lerASessaoPublica();

    expect(await itemNoFunil(cookies, editalId)).toMatchObject({
      etapa: "habilitacao",
      movido_por: "shoyu",
    });
  });

  test("disputa encerrada e em julgamento leva a Habilitação", async () => {
    const { cookies, editalId, compra } = await preparar({ etapa: "disputa" });
    compra.fase = "Disputa encerrada - em julgamento";

    await lerASessaoPublica();

    expect((await itemNoFunil(cookies, editalId)).etapa).toBe("habilitacao");
  });

  test("a proposta mandada à mão, com o edital ainda em Documentos, também anda", async () => {
    const { cookies, editalId, compra } = await preparar({
      etapa: "documentos",
    });
    compra.fase = "Em disputa";

    await lerASessaoPublica();

    expect((await itemNoFunil(cookies, editalId)).etapa).toBe("disputa");
  });

  test("antes da disputa, o edital fica onde está", async () => {
    const { cookies, editalId } = await preparar();

    await lerASessaoPublica();

    expect(await itemNoFunil(cookies, editalId)).toMatchObject({
      etapa: "proposta_enviada",
      movido_por: "pessoa",
    });
  });

  test("a marcação da pessoa não é sobrescrita", async () => {
    const { cookies, editalId, compra } = await preparar();
    compra.fase = "Em disputa";
    await lerASessaoPublica();
    // A pessoa volta o edital para Proposta enviada.
    await chamar(itemDoFunil, {
      metodo: "PUT",
      cookies,
      query: { id: editalId },
      body: { etapa: "proposta_enviada" },
    });
    await esperarAProximaRodada();

    await lerASessaoPublica();

    expect(await itemNoFunil(cookies, editalId)).toMatchObject({
      etapa: "proposta_enviada",
      movido_por: "pessoa",
    });
  });

  test("edital de quem não participa da compra não é lido", async () => {
    const { cookies, editalId, compra } = await preparar();
    compra.participantes = [sim.OUTRO_CNPJ];
    compra.fase = "Em disputa";

    await lerASessaoPublica();

    expect((await itemNoFunil(cookies, editalId)).etapa).toBe(
      "proposta_enviada",
    );
    expect(sim.plataforma.estado.leituras).not.toContain(COMPRA);
  });
});

describe("o chat do pregoeiro (#84)", () => {
  test("as mensagens aparecem no edital, sem repetir", async () => {
    const { cookies, editalId } = await preparar();
    sim.plataforma.pregoeiroDiz(COMPRA, "Bom dia, senhores licitantes.");
    sim.plataforma.pregoeiroDiz(
      COMPRA,
      "Empresa, confirme a marca ofertada no item 1.",
      { para: sim.CNPJ },
    );
    sim.plataforma.pregoeiroDiz(COMPRA, "Recado para outra empresa.", {
      para: sim.OUTRO_CNPJ,
    });

    await lerASessaoPublica();
    await esperarAProximaRodada();
    await lerASessaoPublica();

    const { status, corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(status).toBe(200);
    expect(corpo.mensagens).toEqual([
      expect.objectContaining({
        autor: "Pregoeiro",
        texto: "Bom dia, senhores licitantes.",
        para_a_empresa: false,
      }),
      expect.objectContaining({
        texto: "Empresa, confirme a marca ofertada no item 1.",
        para_a_empresa: true,
      }),
    ]);
  });

  test("de outro Usuário, o edital não mostra nada", async () => {
    const { editalId } = await preparar();
    sim.plataforma.pregoeiroDiz(COMPRA, "Bom dia.");
    await lerASessaoPublica();
    const { cookies: outros } = await sim.entrarNoShoyu({
      telefone: "+5500000000702",
      guardarCredencial: false,
    });

    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies: outros,
      query: { edital_id: editalId },
    });

    expect(corpo.mensagens).toEqual([]);
  });
});

describe("o histórico (#84)", () => {
  test("a leitura entra no histórico, com a tela", async () => {
    const { cookies } = await preparar();

    await lerASessaoPublica();

    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    expect(corpo.acoes.map((acao) => acao.acao)).toEqual(
      expect.arrayContaining([
        "abriu_as_participacoes",
        "leu_a_sessao_publica",
      ]),
    );
    const leitura = corpo.acoes.find(
      (acao) => acao.acao === "leu_a_sessao_publica",
    );
    expect(leitura).toMatchObject({
      tem_tela: true,
      detalhe: expect.stringContaining(COMPRA),
    });
  });
});

// Um PDF de mentira, mas com a assinatura de PDF.
function pdf(texto) {
  return Buffer.from(`%PDF-1.4\n${texto}\n%%EOF`);
}

async function guardarDocumento(usuarioId, tipo) {
  await empresaDoUsuario.enviarDocumento(usuarioId, {
    tipo,
    arquivo: pdf(tipo),
    nome: `${tipo}.pdf`,
    validade: "2099-12-31",
  });
}

const PEDIDOS = [
  "Certidão negativa de débitos trabalhistas (CNDT)",
  "Balanço patrimonial do último exercício",
];

// O pregoeiro convoca a empresa, com o prazo daqui a `horas`.
function convocar(compra, { horas = 2 } = {}) {
  compra.fase = "Em habilitação";
  compra.convocacao = {
    id: "c1",
    para: sim.CNPJ,
    assunto: "Documentos de habilitação",
    prazo: new Date(Date.now() + horas * 3_600_000).toISOString(),
    pedidos: PEDIDOS,
  };
}

async function avisosDaSessaoPublica(cookies) {
  const { corpo } = await chamar(rotaDosAvisos, { cookies });

  return corpo.avisos.filter((aviso) => aviso.tipo === "sessao_publica");
}

function aprovar(cookies, pendenciaId, body) {
  return chamar(pendencia, {
    metodo: "POST",
    cookies,
    query: { id: pendenciaId },
    body,
  });
}

describe("a convocação (#86)", () => {
  test("vira aviso com o prazo e os documentos que o Shoyu tem, sem anexar nada", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);

    await lerASessaoPublica();
    await esperarAProximaRodada();
    await lerASessaoPublica();

    const avisos = await avisosDaSessaoPublica(cookies);
    expect(avisos).toEqual([
      expect.objectContaining({
        evento: "convocacao",
        prazo: compra.convocacao.prazo.replace(/:\d{2}\.\d{3}Z$/, ":00.000Z"),
        assunto: expect.stringContaining("Documentos de habilitação"),
        pendencia_id: expect.any(String),
        documentos: [
          expect.objectContaining({
            tipo: "certidao_trabalhista",
            tem: true,
          }),
          expect.objectContaining({ tipo: "balanco", tem: false }),
        ],
      }),
    ]);
    expect(sim.plataforma.estado.anexos).toEqual([]);
  });

  test("o anexo só sai depois do aprovo, e só os documentos aprovados", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    await guardarDocumento(conta.id, "contrato_social");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);

    // O balanço foi pedido, mas o Shoyu não tem: não dá para aprovar.
    const semOBalanco = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista", "balanco"],
    });
    expect(semOBalanco.status).toBe(400);
    expect(sim.plataforma.estado.anexos).toEqual([]);

    const aprovado = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(aprovado.status).toBe(200);
    expect(aprovado.corpo.pendencia).toMatchObject({
      estado: "enviada",
      aprovado: { documentos: ["certidao_trabalhista"] },
    });
    expect(sim.plataforma.estado.anexos).toEqual([
      {
        compra: COMPRA,
        cnpj: sim.CNPJ,
        arquivos: [
          {
            nome: expect.stringMatching(/trabalhistas/),
            tamanho: pdf("certidao_trabalhista").length,
          },
        ],
      },
    ]);

    // Aprovar de novo não anexa de novo.
    const deNovo = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });
    expect(deNovo.status).toBe(409);
    expect(sim.plataforma.estado.anexos).toHaveLength(1);
  });

  test("o anexo entra no histórico com a tela", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);

    await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    const anexou = corpo.acoes.find(
      (acao) => acao.acao === "anexou_documentos",
    );
    expect(anexou).toMatchObject({ tem_tela: true });
    expect(
      corpo.acoes.find((acao) => acao.acao === "escolheu_os_anexos"),
    ).toMatchObject({
      tem_tela: true,
      detalhe: expect.stringMatching(/trabalhistas/),
    });
  });

  test("o anexo continua no histórico depois de um dia de leituras a cada 5 minutos", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    // Um dia de rodadas: 288 leituras, cada uma com a entrada e a sessão.
    const sessoes = await database.query({
      text: "SELECT id, empresa_id FROM sessoes_na_plataforma WHERE usuario_id = $1;",
      values: [conta.id],
    });
    const daSessao = {
      sessaoId: sessoes.rows[0].id,
      usuarioId: conta.id,
      empresaId: sessoes.rows[0].empresa_id,
    };
    for (let rodada = 0; rodada < 288; rodada++) {
      await acoesModel.registrar(daSessao, { acao: "abriu_a_entrada" });
      await acoesModel.registrar(daSessao, {
        acao: "leu_a_sessao_publica",
        detalhe: `Rodada ${rodada}`,
      });
    }

    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    const acoes = corpo.acoes.map((acao) => acao.acao);
    expect(acoes).toEqual(
      expect.arrayContaining(["escolheu_os_anexos", "anexou_documentos"]),
    );
    expect(acoes[0]).toBe("leu_a_sessao_publica");
  });

  test("prazo vencido bloqueia o anexo e avisa", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    // O tempo passa e o prazo vence.
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );

    const tarde = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(tarde.status).toBe(409);
    expect(tarde.corpo).toMatchObject({ vencida: true });
    expect(sim.plataforma.estado.anexos).toEqual([]);
    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toEqual(["prazo_vencido", "convocacao"]);
  });

  test("a plataforma diz que o prazo acabou: nada sai, e avisa", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    // Na plataforma, o prazo já acabou (o relógio dela manda).
    compra.convocacao.prazo = new Date(Date.now() - 60_000).toISOString();

    const tarde = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(tarde.status).toBe(409);
    expect(sim.plataforma.estado.anexos).toEqual([]);
    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toContain("prazo_vencido");
  });

  test("o cron vence a convocação que ninguém aprovou, e avisa uma vez", async () => {
    const { cookies, editalId, compra } = await preparar();
    convocar(compra);
    await lerASessaoPublica();
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );

    await lerASessaoPublica();
    await lerASessaoPublica();

    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toEqual(["prazo_vencido", "convocacao"]);
    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(corpo.pendencias.map((item) => item.estado)).toEqual(["vencida"]);
  });

  test("a plataforma prorroga o prazo: a convocação reabre e avisa de novo", async () => {
    const { cookies, editalId, compra } = await preparar();
    convocar(compra);
    await lerASessaoPublica();
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );
    await lerASessaoPublica();
    // O pregoeiro prorroga por mais 2 horas.
    compra.convocacao.prazo = new Date(
      Date.now() + 4 * 3_600_000,
    ).toISOString();
    await esperarAProximaRodada();

    await lerASessaoPublica();

    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toEqual(["convocacao", "prazo_vencido", "convocacao"]);
    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: editalId },
    });
    expect(corpo.pendencias).toEqual([
      expect.objectContaining({
        estado: "aberta",
        prazo: compra.convocacao.prazo.replace(/:\d{2}\.\d{3}Z$/, ":00.000Z"),
      }),
    ]);
  });

  test("depois da prorrogação, vencer de novo avisa de novo", async () => {
    const { cookies, compra } = await preparar();
    convocar(compra);
    await lerASessaoPublica();
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );
    await lerASessaoPublica();
    compra.convocacao.prazo = new Date(
      Date.now() + 4 * 3_600_000,
    ).toISOString();
    await esperarAProximaRodada();
    await lerASessaoPublica();
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );

    await lerASessaoPublica();

    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toEqual(["prazo_vencido", "convocacao", "prazo_vencido", "convocacao"]);
  });

  test("o aviso vai por e-mail, com o prazo em destaque", async () => {
    const { conta, cookies, compra } = await preparar();
    await database.query({
      text: "UPDATE usuarios SET email = $2 WHERE id = $1;",
      values: [conta.id, "pessoa-70@exemplo.com.br"],
    });
    convocar(compra);
    await lerASessaoPublica();
    const ambiente = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      EMAIL_REMETENTE: process.env.EMAIL_REMETENTE,
      SHOYU_URL: process.env.SHOYU_URL,
    };
    process.env.RESEND_API_KEY = "chave-de-teste";
    process.env.EMAIL_REMETENTE = "Shoyu <avisos@exemplo.com.br>";
    process.env.SHOYU_URL = "https://shoyu.exemplo.com.br";
    const enviados = [];

    try {
      await avisosModel.enviarEmails({
        fetch: async (url, opcoes) => {
          enviados.push(JSON.parse(opcoes.body));

          return new Response("{}", { status: 200 });
        },
      });
    } finally {
      for (const [nome, valor] of Object.entries(ambiente)) {
        if (valor === undefined) delete process.env[nome];
        else process.env[nome] = valor;
      }
    }

    const [aviso] = await avisosDaSessaoPublica(cookies);
    const daPessoa = enviados.filter((envio) =>
      envio.to.includes("pessoa-70@exemplo.com.br"),
    );
    expect(daPessoa).toHaveLength(1);
    expect(daPessoa[0].subject).toMatch(
      /^Convocação: anexar até o prazo: até \d{2}\/\d{2} às \d{2}:\d{2}$/,
    );
    expect(daPessoa[0].text).toMatch(/^PRAZO: \d{2}\/\d{2} às \d{2}:\d{2}/);
    expect(daPessoa[0].text).toContain(
      `https://shoyu.exemplo.com.br/app#aviso-${aviso.id}`,
    );
  });
});

// O pregoeiro julga a habilitação e abre a janela de intenção de recurso
// por `minutos`.
function abrirJanelaDeRecurso(compra, { minutos = 10 } = {}) {
  compra.fase = "Intenção de recurso";
  compra.recurso = {
    ate: new Date(Date.now() + minutos * 60_000).toISOString(),
  };
}

describe("a janela de recurso (#87)", () => {
  test("a abertura da janela vira aviso com o prazo, e nada é registrado", async () => {
    const { cookies, compra } = await preparar({ etapa: "habilitacao" });
    abrirJanelaDeRecurso(compra);

    await lerASessaoPublica();

    expect(await avisosDaSessaoPublica(cookies)).toEqual([
      expect.objectContaining({
        evento: "recurso",
        prazo: compra.recurso.ate.replace(/:\d{2}\.\d{3}Z$/, ":00.000Z"),
        pendencia_id: expect.any(String),
      }),
    ]);
    expect(sim.plataforma.estado.intencoes).toEqual([]);
  });

  test("a intenção só é registrada com a ordem da pessoa, com o motivo dela", async () => {
    const { cookies, compra } = await preparar({ etapa: "habilitacao" });
    abrirJanelaDeRecurso(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);

    const semMotivo = await aprovar(cookies, aviso.pendencia_id, {
      motivo: "   ",
    });
    expect(semMotivo.status).toBe(400);
    expect(sim.plataforma.estado.intencoes).toEqual([]);

    const motivo =
      "A vencedora não apresentou o atestado de capacidade técnica exigido no item 9.3.";
    const mandou = await aprovar(cookies, aviso.pendencia_id, { motivo });

    expect(mandou.status).toBe(200);
    expect(mandou.corpo.pendencia).toMatchObject({
      estado: "enviada",
      aprovado: { motivo },
    });
    expect(sim.plataforma.estado.intencoes).toEqual([
      { compra: COMPRA, cnpj: sim.CNPJ, motivo },
    ]);
    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    expect(
      corpo.acoes.find((acao) => acao.acao === "registrou_intencao_de_recurso"),
    ).toMatchObject({ tem_tela: true });
  });

  test("janela encerrada bloqueia o registro e avisa", async () => {
    const { cookies, compra } = await preparar({ etapa: "habilitacao" });
    abrirJanelaDeRecurso(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    await database.query(
      "UPDATE pendencias_na_sessao SET prazo = now() - interval '1 minute';",
    );

    const tarde = await aprovar(cookies, aviso.pendencia_id, {
      motivo: "Motivo escrito pela pessoa.",
    });

    expect(tarde.status).toBe(409);
    expect(sim.plataforma.estado.intencoes).toEqual([]);
    const eventos = await avisosDaSessaoPublica(cookies);
    expect(eventos[0]).toMatchObject({
      evento: "prazo_vencido",
      tipo_da_pendencia: "recurso",
    });
  });

  test("a janela que fechou entre duas rodadas avisa, sem nada a aprovar", async () => {
    const { cookies, compra } = await preparar({ etapa: "habilitacao" });
    abrirJanelaDeRecurso(compra, { minutos: -1 });

    await lerASessaoPublica();

    expect(await avisosDaSessaoPublica(cookies)).toEqual([
      expect.objectContaining({
        evento: "prazo_vencido",
        tipo_da_pendencia: "recurso",
      }),
    ]);
  });

  test("a inabilitação vira aviso, uma vez só", async () => {
    const { cookies, compra } = await preparar({ etapa: "habilitacao" });
    compra.fase = "Em habilitação";
    compra.situacao[sim.CNPJ] = "Inabilitada";

    await lerASessaoPublica();
    await esperarAProximaRodada();
    await lerASessaoPublica();

    expect(
      (await avisosDaSessaoPublica(cookies)).map((item) => item.evento),
    ).toEqual(["inabilitacao"]);
  });
});

describe("a resposta ao pregoeiro (#85)", () => {
  const PERGUNTA = "Empresa, confirme a marca ofertada no item 1.";
  const SUGESTAO =
    "Prezado pregoeiro, a marca ofertada no item 1 é [completar].";

  afterEach(() => {
    delete process.env.IA_PROVEDOR;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.IA_MODELO;
  });

  // A IA, simulada: devolve o rascunho da resposta.
  function simularIa(resposta = SUGESTAO) {
    process.env.IA_PROVEDOR = "anthropic";
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
    process.env.IA_MODELO = "modelo-de-teste";

    return jest
      .spyOn(ia, "gerarJson")
      .mockResolvedValue({ dados: { resposta }, modelo: "modelo-de-teste" });
  }

  test("a mensagem do pregoeiro para a empresa vira aviso com a sugestão, e nada é enviado", async () => {
    const { cookies, compra } = await preparar();
    const pedido = simularIa();
    compra.fase = "Em habilitação";
    sim.plataforma.pregoeiroDiz(COMPRA, "Bom dia, senhores licitantes.");
    sim.plataforma.pregoeiroDiz(COMPRA, PERGUNTA, { para: sim.CNPJ });

    await lerASessaoPublica();
    await esperarAProximaRodada();
    await lerASessaoPublica();

    expect(await avisosDaSessaoPublica(cookies)).toEqual([
      expect.objectContaining({
        evento: "mensagem",
        mensagem: PERGUNTA,
        sugestao: SUGESTAO,
        pendencia_id: expect.any(String),
      }),
    ]);
    // Uma vez por mensagem, e só com o que é público.
    expect(pedido).toHaveBeenCalledTimes(1);
    expect(pedido.mock.calls[0][0].entrada).toEqual({
      mensagem_do_pregoeiro: PERGUNTA,
      objeto: "Aquisição de papel A4",
      orgao: "MUNICIPIO DE TESTE",
      empresa: expect.any(String),
    });
    expect(sim.plataforma.estado.respostas).toEqual([]);
  });

  // O pregoeiro escreveu para a empresa, e o Shoyu já leu: devolve o aviso.
  async function pregoeiroPergunta() {
    const preparado = await preparar();
    preparado.compra.fase = "Em habilitação";
    sim.plataforma.pregoeiroDiz(COMPRA, PERGUNTA, { para: sim.CNPJ });
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(preparado.cookies);

    return { ...preparado, aviso };
  }

  test("sem a IA, o aviso vem sem sugestão, para a pessoa escrever", async () => {
    const { aviso } = await pregoeiroPergunta();

    expect(aviso).toMatchObject({ evento: "mensagem", sugestao: null });
  });

  test("só o texto aprovado sai, exatamente, e entra no histórico com a tela", async () => {
    simularIa();
    const { cookies, aviso } = await pregoeiroPergunta();
    const aprovado = "Prezado pregoeiro, a marca ofertada no item 1 é Chamex.";

    const vazio = await aprovar(cookies, aviso.pendencia_id, { texto: "  " });
    expect(vazio.status).toBe(400);
    expect(sim.plataforma.estado.respostas).toEqual([]);

    const resposta = await aprovar(cookies, aviso.pendencia_id, {
      texto: aprovado,
    });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo.pendencia).toMatchObject({
      tipo: "resposta",
      estado: "enviada",
      aprovado: { texto: aprovado },
    });
    expect(sim.plataforma.estado.respostas).toEqual([
      { compra: COMPRA, cnpj: sim.CNPJ, texto: aprovado },
    ]);
    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    const acoes = corpo.acoes.map((acao) => [acao.acao, acao.tem_tela]);
    expect(acoes).toEqual(
      expect.arrayContaining([
        ["escreveu_a_resposta", true],
        ["respondeu_ao_pregoeiro", true],
      ]),
    );

    // Aprovar de novo não manda de novo.
    const deNovo = await aprovar(cookies, aviso.pendencia_id, {
      texto: aprovado,
    });
    expect(deNovo.status).toBe(409);
    expect(sim.plataforma.estado.respostas).toHaveLength(1);
  });

  test("o pregoeiro selecionou outra empresa: nada sai, avisa, e o texto fica para mandar de novo", async () => {
    simularIa();
    const { cookies, aviso } = await pregoeiroPergunta();
    const aprovado = "Prezado pregoeiro, a marca é Chamex.";
    sim.plataforma.pregoeiroDiz(COMPRA, "E a sua empresa?", {
      para: sim.OUTRO_CNPJ,
    });

    const fechado = await aprovar(cookies, aviso.pendencia_id, {
      texto: aprovado,
    });

    expect(fechado.status).toBe(409);
    expect(fechado.corpo.erro).toMatch(/selecion/);
    expect(sim.plataforma.estado.respostas).toEqual([]);
    const [depois] = await avisosDaSessaoPublica(cookies);
    expect(depois.sugestao).toBe(aprovado);
    const { corpo } = await chamar(acoesNaPlataforma, { cookies });
    expect(corpo.acoes[0]).toMatchObject({
      acao: "campo_de_resposta_fechado",
      tem_tela: true,
    });

    // O pregoeiro volta para a empresa: um clique manda.
    sim.plataforma.pregoeiroDiz(COMPRA, "Pode responder.", {
      para: sim.CNPJ,
    });
    const deNovo = await aprovar(cookies, aviso.pendencia_id, {
      texto: aprovado,
    });
    expect(deNovo.status).toBe(200);
    expect(sim.plataforma.estado.respostas).toEqual([
      { compra: COMPRA, cnpj: sim.CNPJ, texto: aprovado },
    ]);
  });
});

describe("falha no meio (ADR 0003)", () => {
  test("a tela da sessão pública foge do esperado: para e chama a pessoa", async () => {
    const { cookies, compra } = await preparar();
    // A plataforma mudou a tela: a fase sumiu.
    compra.fase = "";

    await lerASessaoPublica();

    const situacao = await chamar(sessaoNaPlataforma, { cookies });
    expect(situacao.corpo.sessao).toMatchObject({
      estado: "parou",
      motivo: expect.stringMatching(/tela que não conhece/),
    });
    const { corpo } = await chamar(rotaDosAvisos, { cookies });
    expect(corpo.avisos.map((aviso) => aviso.tipo)).toContain("sessao");
    // O aviso leva à aba Acesso, onde a parada tem a última tela (#83).
    const historico = await chamar(acoesNaPlataforma, { cookies });
    expect(historico.corpo.acoes[0]).toMatchObject({
      acao: "parou",
      tem_tela: true,
    });

    // Parada, a sessão não é usada de novo até a pessoa entrar outra vez.
    sim.plataforma.estado.leituras.length = 0;
    await esperarAProximaRodada();
    await lerASessaoPublica();
    expect(sim.plataforma.estado.leituras).toEqual([]);
  });

  test("o pregoeiro trocou a convocação depois do aprovo: nada sai na outra, e chama a pessoa", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    compra.convocacao = {
      ...compra.convocacao,
      id: "c2",
      assunto: "Proposta ajustada",
      pedidos: ["Proposta ajustada ao lance final"],
    };

    const resposta = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(resposta.corpo.pendencia).toMatchObject({ estado: "falhou" });
    expect(sim.plataforma.estado.anexos).toEqual([]);
    const situacao = await chamar(sessaoNaPlataforma, { cookies });
    expect(situacao.corpo.sessao).toMatchObject({ estado: "parou" });
  });

  test("o relogin para antes do anexo: nada sai, e dá para aprovar de novo", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    // O login caiu, e o gov.br mostra o desafio anti-robô no relogin.
    sim.plataforma.derrubarSessoes();
    sim.plataforma.estado.confiaveis.clear();
    sim.plataforma.estado.captcha = true;

    const resposta = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(resposta.status).toBe(409);
    expect(resposta.corpo.erro).toMatch(/nada foi enviado/);
    expect(sim.plataforma.estado.anexos).toEqual([]);
    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: aviso.edital_id },
    });
    expect(corpo.pendencias[0]).toMatchObject({ estado: "aberta" });
  });

  test("sem a página das participações configurada, não lê nem para a sessão", async () => {
    const { cookies, compra } = await preparar();
    compra.fase = "Em disputa";
    delete process.env.COMPRAS_GOV_PARTICIPACOES;

    await lerASessaoPublica();

    expect(sim.plataforma.estado.leituras).toEqual([]);
    const situacao = await chamar(sessaoNaPlataforma, { cookies });
    expect(situacao.corpo.sessao.estado).toBe("pronta");
    expect(sim.logs.join("\n")).toMatch(/COMPRAS_GOV_PARTICIPACOES/);
  });

  test("o cofre não abre (chave trocada): 503 neutro, nada sai, e a convocação continua aberta", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    process.env.COFRE_CHAVE = crypto.randomBytes(32).toString("base64");

    const resposta = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(resposta.status).toBe(503);
    expect(resposta.corpo.erro).not.toMatch(/COFRE/);
    expect(sim.plataforma.estado.anexos).toEqual([]);
    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: aviso.edital_id },
    });
    expect(corpo.pendencias[0]).toMatchObject({
      estado: "aberta",
      aprovado: null,
    });
  });

  test("sem a sessão pronta, o aprovo não envia nada e pode ser tentado de novo", async () => {
    const { conta, cookies, compra } = await preparar();
    await guardarDocumento(conta.id, "certidao_trabalhista");
    convocar(compra);
    await lerASessaoPublica();
    const [aviso] = await avisosDaSessaoPublica(cookies);
    await database.query(
      "UPDATE sessoes_na_plataforma SET estado = 'parou', motivo = 'navegador';",
    );

    const resposta = await aprovar(cookies, aviso.pendencia_id, {
      documentos: ["certidao_trabalhista"],
    });

    expect(resposta.status).toBe(409);
    expect(resposta.corpo.erro).toMatch(/aba Acesso/);
    expect(sim.plataforma.estado.anexos).toEqual([]);
    const { corpo } = await chamar(sessaoPublicaDoEdital, {
      cookies,
      query: { edital_id: aviso.edital_id },
    });
    expect(corpo.pendencias[0]).toMatchObject({
      estado: "aberta",
      aprovado: null,
    });
  });
});

describe("a página do edital", () => {
  test("mostra o chat do pregoeiro e a convocação para quem entrou", async () => {
    const { cookies, editalId, compra } = await preparar();
    sim.plataforma.pregoeiroDiz(COMPRA, "Senhores, a sessão vai começar.");
    convocar(compra);
    await lerASessaoPublica();

    const resposta = await fetch(`${urlDeTeste()}/editais/${editalId}`, {
      headers: { cookie: `shoyu_sessao=${cookies.shoyu_sessao}` },
    });
    const pagina = (await resposta.text()).replace(/<!-- -->/g, "");

    expect(pagina).toContain('aria-label="Sessão pública"');
    expect(pagina).toContain("Senhores, a sessão vai começar.");
    expect(pagina).toContain("Convocação: Convocação de anexo");
    expect(pagina).toContain("Esperando a sua ordem, no aviso");
  });

  test("mostra a resposta ao pregoeiro esperando a ordem, sem prazo", async () => {
    const { cookies, editalId, compra } = await preparar();
    compra.fase = "Em habilitação";
    sim.plataforma.pregoeiroDiz(COMPRA, "Confirme a marca.", {
      para: sim.CNPJ,
    });
    await lerASessaoPublica();

    const resposta = await fetch(`${urlDeTeste()}/editais/${editalId}`, {
      headers: { cookie: `shoyu_sessao=${cookies.shoyu_sessao}` },
    });
    const pagina = (await resposta.text()).replace(/<!-- -->/g, "");

    expect(pagina).toContain(
      "<b>Resposta ao pregoeiro: Confirme a marca.</b> · Esperando a sua ordem, no aviso",
    );
    expect(pagina).not.toContain("só lê o chat");
  });

  test("sem entrar, a página não mostra a sessão pública", async () => {
    const { editalId } = await preparar();
    sim.plataforma.pregoeiroDiz(COMPRA, "Senhores, a sessão vai começar.");
    await lerASessaoPublica();

    const resposta = await fetch(`${urlDeTeste()}/editais/${editalId}`);

    expect(await resposta.text()).not.toContain(
      "Senhores, a sessão vai começar.",
    );
  });
});
