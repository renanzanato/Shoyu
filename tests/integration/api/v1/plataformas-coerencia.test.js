import { urlDeTeste } from "infra/ambiente-de-teste.js";
import database from "infra/database.js";
import edital from "models/edital.js";

// Coerência de ponta a ponta na fronteira HTTP (issue #30):
// - GET /api/v1/editais/[id] (como_participar e fase_na_origem)
// - GET /editais/[id] (SSR)
// - GET /api/v1/status (qualidade.indicadores.cobertura e editais.plataformas)
//
// Garante que apenas bllcompras.com, bnccompras.com e
// portaldecompraspublicas.com.br entram como integradas na Cobertura de
// verificação, que bll.org.br e bnc.org.br ficam explicitamente como Sem
// integração sem distorcer a cobertura, e que Licitanet e ambas as variantes
// do Licitações-e (BB) recebem a mesma classificação coerente no detalhe e no
// status operacional.

const PREFIXO = "teste-coerencia-plataformas-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function criarEdital(
  sufixo,
  { link, confirmacaoPlataforma = null } = {},
) {
  const numero = PREFIXO + sufixo;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: `Aquisição de materiais (${sufixo})`,
    modalidadeId: 6,
    modalidadeNome: "Pregão - Eletrônico",
    situacaoCompraId: 1,
    dataAberturaProposta: daquiADias(-2),
    dataEncerramentoProposta: daquiADias(15),
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    linkSistemaOrigem: link,
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
  });

  const { rows } = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });
  const id = rows[0].id;

  if (confirmacaoPlataforma) {
    await database.query({
      text: `
        INSERT INTO conferencias_na_origem (
          edital_id, conferido_em, plataforma, url, fase, texto, encerramento,
          estado, confirmado_em, valido_ate, tentativa_resultado
        )
        VALUES (
          $1, now(), $2, $3, 'aberta', 'RECEPÇÃO DE PROPOSTAS',
          now() + interval '10 days', 'aceitando', now(),
          now() + interval '3 hours', 'confirmado'
        );
      `,
      values: [id, confirmacaoPlataforma, link],
    });
  }

  return id;
}

async function buscarJson(caminho) {
  const resposta = await fetch(`${urlDeTeste()}${caminho}`);

  expect(resposta.status).toBe(200);

  return resposta.json();
}

function mapaPorPlataforma(lista) {
  return Object.fromEntries(lista.map((linha) => [linha.plataforma, linha]));
}

beforeEach(limpar);
afterEach(limpar);

test("detalhe HTTP e /api/v1/status concordam em nomes, Sem integração e denominador de Cobertura de verificação", async () => {
  const statusAntes = await buscarJson("/api/v1/status");
  const coberturaAntes = mapaPorPlataforma(
    statusAntes.qualidade.indicadores.cobertura,
  );
  const plataformasAntes = mapaPorPlataforma(statusAntes.editais.plataformas);

  const casos = [
    {
      sufixo: "bll-integrada",
      link: "https://bllcompras.com/Process/ProcessView?param1=ok",
      confirmacaoPlataforma: "bll",
      plataformaId: "bll",
      nomeEsperado: "BLL Compras",
      integrada: true,
    },
    {
      sufixo: "bll-org",
      link: "https://bll.org.br/Process/ProcessView?param1=sem-leitor",
      plataformaId: "bll_org",
      nomeEsperado: "BLL Compras",
      integrada: false,
    },
    {
      sufixo: "bnc-integrada",
      link: "https://bnccompras.com/Process/ProcessView?param1=ok",
      confirmacaoPlataforma: "bnc",
      plataformaId: "bnc",
      nomeEsperado: "BNC Compras",
      integrada: true,
    },
    {
      sufixo: "bnc-org",
      link: "https://bnc.org.br/Process/ProcessView?param1=sem-leitor",
      plataformaId: "bnc_org",
      nomeEsperado: "BNC Compras",
      integrada: false,
    },
    {
      sufixo: "licitanet",
      link: "https://licitanet.com.br/sessao/195943",
      plataformaId: "licitanet",
      nomeEsperado: "Licitanet",
      integrada: false,
    },
    {
      sufixo: "bb-v1",
      link: "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1001",
      plataformaId: "bb_licitacoes",
      nomeEsperado: "Licitações-e (BB)",
      integrada: false,
    },
    {
      sufixo: "bb-v2",
      link: "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1002",
      plataformaId: "bb_licitacoes",
      nomeEsperado: "Licitações-e (BB)",
      integrada: false,
    },
    {
      sufixo: "parecido-com-bll",
      link: "https://bllcompras.com.exemplo.com/Process/ProcessView?param1=x",
      plataformaId: "outros",
      nomeEsperado: null,
      integrada: false,
    },
    {
      sufixo: "sem-link",
      link: null,
      plataformaId: "sem_link",
      nomeEsperado: null,
      integrada: false,
    },
  ];

  const ids = {};

  for (const caso of casos) {
    ids[caso.sufixo] = await criarEdital(caso.sufixo, caso);
  }

  // 1. Fronteira HTTP do status operacional.
  const statusDepois = await buscarJson("/api/v1/status");
  const coberturaDepois = mapaPorPlataforma(
    statusDepois.qualidade.indicadores.cobertura,
  );
  const plataformasDepois = mapaPorPlataforma(statusDepois.editais.plataformas);

  const deltaAbertos = (id) =>
    (coberturaDepois[id]?.abertos ?? 0) - (coberturaAntes[id]?.abertos ?? 0);
  const deltaVerificados = (id) =>
    (coberturaDepois[id]?.verificadosNaOrigem ?? 0) -
    (coberturaAntes[id]?.verificadosNaOrigem ?? 0);
  const deltaFeed = (id) =>
    (plataformasDepois[id]?.total ?? 0) - (plataformasAntes[id]?.total ?? 0);

  // bll.org.br e bnc.org.br NÃO entram no denominador de bll / bnc.
  expect(coberturaDepois.bll).toMatchObject({
    plataforma: "bll",
    nome: "BLL Compras",
    integrada: true,
    lacuna: null,
  });
  expect(deltaAbertos("bll")).toBe(1);
  expect(deltaVerificados("bll")).toBe(1);
  expect(deltaFeed("bll")).toBe(1);
  if ((coberturaAntes.bll?.abertos ?? 0) === 0) {
    expect(coberturaDepois.bll.cobertura).toBe(1);
  }

  expect(coberturaDepois.bll_org).toMatchObject({
    plataforma: "bll_org",
    nome: "BLL Compras",
    integrada: false,
    lacuna: expect.stringMatching(/bll\.org\.br.*sem integração/i),
  });
  expect(deltaAbertos("bll_org")).toBe(1);
  expect(deltaVerificados("bll_org")).toBe(0);
  expect(deltaFeed("bll_org")).toBe(1);

  expect(coberturaDepois.bnc).toMatchObject({
    plataforma: "bnc",
    nome: "BNC Compras",
    integrada: true,
    lacuna: null,
  });
  expect(deltaAbertos("bnc")).toBe(1);
  expect(deltaVerificados("bnc")).toBe(1);
  expect(deltaFeed("bnc")).toBe(1);
  if ((coberturaAntes.bnc?.abertos ?? 0) === 0) {
    expect(coberturaDepois.bnc.cobertura).toBe(1);
  }

  expect(coberturaDepois.bnc_org).toMatchObject({
    plataforma: "bnc_org",
    nome: "BNC Compras",
    integrada: false,
    lacuna: expect.stringMatching(/bnc\.org\.br.*sem integração/i),
  });
  expect(deltaAbertos("bnc_org")).toBe(1);
  expect(deltaVerificados("bnc_org")).toBe(0);
  expect(deltaFeed("bnc_org")).toBe(1);

  // Licitanet e ambas as variantes do Licitações-e (BB) saem de "outros".
  expect(coberturaDepois.licitanet).toMatchObject({
    plataforma: "licitanet",
    nome: "Licitanet",
    integrada: false,
    lacuna: "Licitanet: sem integração",
  });
  expect(deltaAbertos("licitanet")).toBe(1);
  expect(deltaFeed("licitanet")).toBe(1);

  expect(coberturaDepois.bb_licitacoes).toMatchObject({
    plataforma: "bb_licitacoes",
    nome: "Licitações-e (BB)",
    integrada: false,
    lacuna: "Licitações-e (BB): sem integração",
  });
  expect(deltaAbertos("bb_licitacoes")).toBe(2);
  expect(deltaFeed("bb_licitacoes")).toBe(2);

  // Apenas o domínio desconhecido entra em "outros", e sem link em "sem_link".
  expect(deltaAbertos("outros")).toBe(1);
  expect(deltaAbertos("sem_link")).toBe(1);

  // 2. Fronteira HTTP do detalhe de cada edital concordando com o status.
  for (const caso of casos) {
    const detalhe = await buscarJson(`/api/v1/editais/${ids[caso.sufixo]}`);
    const linhaCobertura = coberturaDepois[caso.plataformaId];

    expect(detalhe.como_participar.plataforma.nome).toBe(caso.nomeEsperado);

    if (caso.nomeEsperado !== null) {
      expect(linhaCobertura.nome).toBe(detalhe.como_participar.plataforma.nome);
    }

    if (caso.integrada) {
      expect(detalhe.fase_na_origem).toMatchObject({
        estado: "aceitando",
        fonte: { nome: caso.nomeEsperado, link: caso.link },
        motivo: null,
      });
      expect(linhaCobertura.integrada).toBe(true);
    } else if (caso.link === null) {
      expect(detalhe.fase_na_origem).toMatchObject({
        estado: "nao_confirmado",
        motivo: "sem_link",
      });
      expect(linhaCobertura.integrada).toBe(false);
    } else {
      expect(detalhe.fase_na_origem).toMatchObject({
        estado: "nao_confirmado",
        motivo: "sem_integracao",
      });
      expect(linhaCobertura.integrada).toBe(false);

      if (caso.nomeEsperado !== null) {
        expect(detalhe.fase_na_origem.descricao).toContain(
          `(${caso.nomeEsperado})`,
        );
      }
    }
  }

  // 3. Página SSR /editais/[id] preserva o mesmo nome em Como participar e na
  // fase na origem para bll.org.br, Licitanet e Licitações-e (BB).
  for (const [sufixo, nome] of [
    ["bll-org", "BLL Compras"],
    ["bnc-org", "BNC Compras"],
    ["licitanet", "Licitanet"],
    ["bb-v1", "Licitações-e (BB)"],
    ["bb-v2", "Licitações-e (BB)"],
  ]) {
    const resposta = await fetch(`${urlDeTeste()}/editais/${ids[sufixo]}`);
    const html = (await resposta.text()).replace(/<!-- -->/g, "");

    expect(resposta.status).toBe(200);
    expect(html).toContain(`<strong>${nome}. </strong>`);
    expect(html).toContain(
      `Fase na plataforma de origem não confirmada (${nome}): o Shoyu ainda não lê a fase nesta plataforma.`,
    );
  }
});
