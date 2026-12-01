import { urlDeTeste } from "tests/ambiente.js";
import { semear } from "../../../semear-edital.js";
import database from "infra/database.js";
import ia from "infra/ia.js";
import edital from "models/edital.js";
import exigencias from "models/exigencias.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";
import { getServerSideProps } from "pages/editais/[id].js";
import {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} from "tests/integration/pncp-simulado.js";

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";
import arquivosDaDispensa from "tests/fixtures/pncp/arquivos-46634044000174-2024-166.json";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(async () => {
  await limpar();
}, 30000);

afterEach(async () => {
  delete process.env.SHOYU_PNCP_SOB_DEMANDA;
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-pagina-edital-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Salva o edital real da dispensa, com itens e arquivos, e devolve o id.
async function salvarEdital(nome, campos = {}) {
  const { id } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: PREFIXO + nome,
      ...campos,
    },
    { itens: itensDaDispensa, arquivos: arquivosDaDispensa },
  );

  return id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function abrir(id, { cookie } = {}) {
  const resposta = await fetch(`${urlDeTeste()}/editais/${id}`, {
    headers: cookie ? { Cookie: cookie } : {},
  });

  // O React separa textos vizinhos com <!-- -->; sem eles o HTML fica
  // parecido com o que a pessoa lê.
  const html = (await resposta.text()).replace(/<!-- -->/g, "");

  return { status: resposta.status, html };
}

test("mostra quem ganhou cada item no PNCP, e o resultado cancelado como cancelado", async () => {
  const id = await salvarEdital("com-resultado");
  // Como o modo "resultados" do cron grava (models/resultado-no-pncp.js),
  // com a resposta real do item 1 e o item 2 cancelado.
  await database.query({
    text: `
      INSERT INTO resultados_dos_itens (
        edital_id, numero_item, sequencial_resultado, ni_fornecedor,
        nome_fornecedor, valor_unitario_homologado, valor_total_homologado,
        situacao, dados_pncp
      ) VALUES
        ($1, 1, 1, '18975503000148', 'SELT SERV.ESTRUTURAS E LOCACOES TEMP.LTDA', 144, 8064, 'informado', '{}'),
        ($1, 2, 1, '18975503000148', 'SELT SERV.ESTRUTURAS E LOCACOES TEMP.LTDA', 239, 3824, 'cancelado', '{}');
    `,
    values: [id],
  });

  const { html } = await abrir(id);

  expect(html).toContain("SELT SERV.ESTRUTURAS E LOCACOES TEMP.LTDA");
  // O valor vem com espaço inseparável depois do R$.
  expect(html).toMatch(/R\$\s144,00 por unidade/);
  expect(html).toMatch(
    /<li class="cancelado">.*R\$\s3\.824,00 no total<span class="selo-cancelado"> Cancelado/,
  );
  expect(html).toContain(
    'href="https://pncp.gov.br/app/editais/46634044000174/2024/166"',
  );
});

test("mostra o edital completo", async () => {
  const id = await salvarEdital("aberto", {
    dataEncerramentoProposta: daquiADias(10),
  });

  const { status, html } = await abrir(id);

  expect(status).toBe(200);
  expect(html).toContain(
    "SERVICO DE LOCACAO DE BANHEIROS QUIMICOS PARA REALIZACAO DE EVENTOS-SECULT",
  );
  expect(html).toContain(editalDaDispensa.orgaoEntidade.razaoSocial);
  expect(html).toContain(
    `${editalDaDispensa.unidadeOrgao.municipioNome}/${editalDaDispensa.unidadeOrgao.ufSigla}`,
  );
  expect(html).toContain(editalDaDispensa.modalidadeNome);
  expect(html).toContain("(horário de Brasília)");
  expect(html).not.toContain("Proposta encerrada");

  // Itens: descrição, quantidade e valor.
  expect(html).toContain(itensDaDispensa[0].descricao);
  expect(html).toContain("Quantidade");

  // Documentos, com o link de cada um.
  for (const documento of arquivosDaDispensa) {
    expect(html).toContain(documento.titulo);
  }

  expect(html).toContain("Ver no PNCP / site do órgão");
});

describe("no visual do Shoyu", () => {
  const TELEFONE = "+5500000000913";

  async function limparConta() {
    await database.query({
      text: "DELETE FROM usuarios WHERE telefone = $1;",
      values: [TELEFONE],
    });
  }

  beforeEach(limparConta);
  afterAll(limparConta);

  test("a página usa as folhas do visual unificado e o logo", async () => {
    const id = await salvarEdital("visual");

    const { html } = await abrir(id);

    expect(html).toContain('href="/css/tokens.css"');
    expect(html).toContain('href="/css/edital.css"');
    expect(html).toContain('class="logo-anim"');
    expect(html).toMatch(/<title[^>]*>Shoyu · [^<]+<\/title>/);
  });

  test("quem não entrou volta para a busca (/)", async () => {
    const id = await salvarEdital("volta-visitante");

    const { html } = await abrir(id);

    expect(html).toMatch(/<a class="volta" href="\/">/);
    expect(html).not.toContain('href="/app#oportunidades"');
  });

  test("quem entrou volta para as Oportunidades do painel", async () => {
    const id = await salvarEdital("volta-logado");
    const conta = await usuario.entrarComTelefone(TELEFONE);
    const { token } = await sessao.criar(conta.id);

    const { status, html } = await abrir(id, {
      cookie: `${sessao.NOME_DO_COOKIE}=${token}`,
    });

    expect(status).toBe(200);
    expect(html).toMatch(/<a class="volta" href="\/app#oportunidades">/);
    expect(html).toMatch(/<a class="logo-anim" href="\/app#oportunidades"/);
  });
});

test("o botão leva ao original", async () => {
  const id = await salvarEdital("link");
  const encontrado = await edital.buscarPorId(id);

  const { html } = await abrir(id);

  expect(encontrado.link_original).toEqual(expect.any(String));
  expect(html).toContain(
    `href="${encontrado.link_original.replace(/&/g, "&amp;")}"`,
  );
});

test("edital com prazo vencido mostra a elegibilidade", async () => {
  const id = await salvarEdital("encerrado", {
    dataEncerramentoProposta: daquiADias(-1),
  });

  const { status, html } = await abrir(id);

  expect(status).toBe(200);
  expect(html).toContain("Prazo de nova proposta encerrado");
  expect(html).not.toContain("Proposta encerrada");
});

test("getServerSideProps traz a elegibilidade do model", async () => {
  const id = await salvarEdital("suspenso-props", {
    situacaoCompraId: 4,
    situacaoCompraNome: "Suspensa",
    dataEncerramentoProposta: daquiADias(10),
  });

  const resultado = await getServerSideProps({ params: { id }, query: {} });

  expect(resultado.props.edital.elegibilidade).toMatchObject({
    status: "suspensa",
    texto: "Licitação suspensa",
  });
});

test("getServerSideProps hidrata edital pendente sob demanda e degrada sem erro quando o PNCP falha", async () => {
  const { id } = await semear({
    ...editalDaDispensa,
    numeroControlePNCP: PREFIXO + "ssr-sob-demanda",
    dataEncerramentoProposta: daquiADias(10),
  });

  process.env.SHOYU_PNCP_SOB_DEMANDA = "1";
  injetarRelogioDoPncp();
  simularFetchDoPncp({
    itens: itensDaDispensa,
    arquivos: arquivosDaDispensa,
  });

  const hidratado = await getServerSideProps({ params: { id }, query: {} });

  expect(hidratado.props.edital.itens).toHaveLength(2);
  expect(hidratado.props.edital.arquivos).toHaveLength(4);

  const { id: idComFalha } = await semear({
    ...editalDaDispensa,
    numeroControlePNCP: PREFIXO + "ssr-falha",
    dataEncerramentoProposta: daquiADias(10),
  });

  jest.restoreAllMocks();
  injetarRelogioDoPncp();
  simularFetchDoPncp({
    itens: () => ({ status: 503 }),
    arquivos: () => ({ status: 503 }),
  });

  const degradado = await getServerSideProps({
    params: { id: idComFalha },
    query: {},
  });

  expect(degradado.props.edital.id).toBe(idComFalha);
  expect(degradado.props.edital.itens).toEqual([]);
  expect(degradado.props.edital.arquivos).toEqual([]);
});

describe("lerSozinho nas exigências", () => {
  const CNPJ = "ZZTESTELERS015";

  beforeEach(async () => {
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [CNPJ],
    });
    await database.query({
      text: `
        INSERT INTO empresas (cnpj, razao_social, pode_licitar,
          situacao_cadastral_nome, porte_id, ramos)
        VALUES ($1, 'EMPRESA LER SOZINHO LTDA', true, 'ATIVA', 1, '{}');
      `,
      values: [CNPJ],
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [CNPJ],
    });
  });

  test("checklist sem exigências e IA ativa: a página lê sozinha", async () => {
    jest.spyOn(ia, "configurada").mockReturnValue(true);
    const id = await salvarEdital("ler-sozinho-com-ia");

    const resultado = await getServerSideProps({
      params: { id },
      query: { cnpj: CNPJ },
    });

    expect(resultado.props.lerSozinho).toBe(true);
  });

  test("checklist sem exigências e IA inativa: não tenta ler (evita 503)", async () => {
    jest.spyOn(ia, "configurada").mockReturnValue(false);
    const id = await salvarEdital("ler-sozinho-sem-ia");

    const resultado = await getServerSideProps({
      params: { id },
      query: { cnpj: CNPJ },
    });

    expect(resultado.props.lerSozinho).toBe(false);
  });
});

test("valor não informado", async () => {
  const id = await salvarEdital("sem-valor", { valorTotalEstimado: null });

  const { html } = await abrir(id);

  expect(html).toContain("não informado");
});

test.each([["00000000-0000-0000-0000-000000000000"], ["nao-e-um-id"]])(
  "edital inexistente (%p): 404 amigável",
  async (id) => {
    const { status, html } = await abrir(id);

    expect(status).toBe(404);
    expect(html).toContain("Não achamos esta página");
    expect(html).toContain('href="/"');
    // No visual do Shoyu, como a página do edital.
    expect(html).toContain('href="/css/edital.css"');
    expect(html).toContain('class="logo-anim"');
  },
);

test("funciona no celular: tem a meta viewport", async () => {
  const id = await salvarEdital("celular");

  const { html } = await abrir(id);

  expect(html).toMatch(
    /<meta name="viewport" content="width=device-width, initial-scale=1"[^>]*>/,
  );
});

test("mostra como participar", async () => {
  const id = await salvarEdital("como-participar", {
    linkSistemaOrigem: "https://bllcompras.com/Process/ProcessView?param1=x",
    srp: true,
  });

  const { html } = await abrir(id);

  expect(html).toContain("Como participar");
  expect(html).toContain("BLL Compras");
  expect(html).toContain("cadastro de fornecedor na BLL Compras");
  expect(html).toContain(
    'href="https://bllcompras.com/Process/ProcessView?param1=x"',
  );
  expect(html).toContain("Dispensa com disputa");
  expect(html).toContain("não é obrigado a comprar toda a quantidade");
});

test("sem link de onde enviar, manda olhar o edital e não mostra link quebrado", async () => {
  const id = await salvarEdital("sem-link", {
    linkSistemaOrigem: "CONFORME EDITAL",
  });

  const { html } = await abrir(id);

  expect(html).toContain("O PNCP não informa onde enviar a proposta");
  expect(html).not.toContain('href="CONFORME EDITAL"');
});

describe("o que o edital exige", () => {
  async function guardarExigencias(id, exigencias) {
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [id, JSON.stringify(exigencias)],
    });
  }

  test("ainda não lido: botão para ler com IA", async () => {
    const id = await salvarEdital("exigencias-botao");

    const { html } = await abrir(id);

    expect(html).toContain("O que o edital exige");
    expect(html).toContain("Ler as exigências com IA");
  });

  test("já lido: mostra as exigências por categoria, com a página", async () => {
    const id = await salvarEdital("exigencias-lidas");
    await guardarExigencias(id, {
      situacao: "lidas",
      mensagem: null,
      arquivo: {
        titulo: "edital.pdf",
        url: "https://pncp.gov.br/arquivos/1",
        no_zip: null,
      },
      exigencias: [
        {
          categoria: "economica",
          descricao: "Balanço patrimonial do último ano.",
          trecho: "Balanço patrimonial do último exercício social",
          pagina: 7,
        },
        {
          categoria: "fiscal",
          descricao: "Certidão negativa de débitos federais.",
          trecho: "Certidão Negativa de Débitos relativos aos Tributos",
          pagina: 3,
        },
      ],
      modelo: "modelo-de-teste",
      lidas_em: "2026-11-18T12:00:00.000Z",
    });

    const { html } = await abrir(id);

    expect(html).not.toContain("Ler as exigências com IA");
    // As categorias na ordem de models/exigencias.js: fiscal antes de
    // econômica.
    expect(html.indexOf("Certidões e regularidade fiscal")).toBeLessThan(
      html.indexOf("Situação financeira"),
    );
    expect(html).toContain("Certidão negativa de débitos federais.");
    expect(html).toContain('href="https://pncp.gov.br/arquivos/1#page=3"');
    expect(html).toContain("página 3");
    expect(html).toContain("confira no edital");
  });

  test("lido de mais de um arquivo: cada exigência aponta a página no arquivo dela", async () => {
    const id = await salvarEdital("exigencias-dois-arquivos");
    const doEdital = {
      titulo: "edital.pdf",
      url: "https://pncp.gov.br/arquivos/1",
    };
    const tr = {
      titulo: "termo-de-referencia.pdf",
      url: "https://pncp.gov.br/arquivos/2",
    };
    await guardarExigencias(id, {
      situacao: "lidas",
      mensagem: null,
      arquivo: { ...doEdital, no_zip: null },
      exigencias: [
        {
          categoria: "fiscal",
          documento: "certidao_federal",
          descricao: "Certidão negativa de débitos federais.",
          trecho: "Certidão Negativa de Débitos relativos aos Tributos",
          pagina: 3,
          arquivo: doEdital,
        },
        {
          categoria: "economica",
          documento: "balanco",
          descricao: "Balanço patrimonial do último ano.",
          trecho: "Balanço patrimonial do último exercício social",
          pagina: 5,
          arquivo: tr,
        },
      ],
      modelo: "modelo-de-teste",
      lidas_em: "2026-11-20T12:00:00.000Z",
      versao: exigencias.VERSAO,
    });

    const { html } = await abrir(id);

    expect(html).toContain('href="https://pncp.gov.br/arquivos/1#page=3"');
    expect(html).toContain('href="https://pncp.gov.br/arquivos/2#page=5"');
    expect(html).not.toContain('href="https://pncp.gov.br/arquivos/1#page=5"');
    expect(html).toContain("edital.pdf");
    expect(html).toContain("termo-de-referencia.pdf");
  });

  test("não deu para ler: mostra o motivo", async () => {
    const id = await salvarEdital("exigencias-ilegivel");
    await guardarExigencias(id, {
      situacao: "ilegivel",
      mensagem: "O edital é um PDF escaneado (imagem).",
      arquivo: {
        titulo: "edital.pdf",
        url: "https://pncp.gov.br/a",
        no_zip: null,
      },
      exigencias: [],
      modelo: null,
      lidas_em: "2026-11-18T12:00:00.000Z",
    });

    const { html } = await abrir(id);

    expect(html).toContain("O edital é um PDF escaneado (imagem).");
    expect(html).not.toContain("Ler as exigências com IA");
  });
});

describe("checklist da empresa", () => {
  // CNPJ alfanumérico válido (passa nos dígitos verificadores) que nunca
  // será de uma empresa de verdade.
  const CNPJ = "ZZCHECKLIST087";

  beforeEach(async () => {
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [CNPJ],
    });
    await database.query({
      text: `
        INSERT INTO empresas (cnpj, razao_social, pode_licitar,
          situacao_cadastral_nome, porte_id, ramos)
        VALUES ($1, 'EMPRESA DO CHECKLIST LTDA', true, 'ATIVA', 1, '{}');
      `,
      values: [CNPJ],
    });
  });

  afterAll(async () => {
    await database.query({
      text: "DELETE FROM empresas WHERE cnpj = $1;",
      values: [CNPJ],
    });
  });

  const LIDAS = {
    situacao: "lidas",
    mensagem: null,
    arquivo: {
      titulo: "edital.pdf",
      url: "https://pncp.gov.br/arquivos/1",
      no_zip: null,
    },
    exigencias: [
      {
        categoria: "fiscal",
        documento: "cnpj",
        descricao: "Inscrição no CNPJ.",
        trecho: "prova de inscrição no Cadastro Nacional de Pessoas Jurídicas",
        pagina: 2,
      },
      {
        categoria: "fiscal",
        documento: "certidao_fgts",
        descricao: "Regularidade com o FGTS.",
        trecho: "prova de regularidade relativa ao FGTS",
        pagina: 2,
      },
      {
        categoria: "economica",
        documento: "balanco",
        descricao: "Balanço patrimonial.",
        trecho: "Balanço patrimonial do último exercício social",
        pagina: 3,
      },
    ],
    modelo: "modelo-de-teste",
    lidas_em: "2026-11-18T12:00:00.000Z",
    versao: exigencias.VERSAO,
  };

  test("com as exigências lidas: o checklist com o que falta", async () => {
    const id = await salvarEdital("checklist-lidas");
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [id, JSON.stringify(LIDAS)],
    });

    const { status, html } = await abrir(`${id}?cnpj=${CNPJ}`);

    expect(status).toBe(200);
    expect(html).toContain("Checklist da EMPRESA DO CHECKLIST LTDA");
    // O CNPJ o Shoyu confere; FGTS e balanço a empresa marca (no servidor
    // ainda não há marcação: o navegador carrega depois).
    expect(html).toContain("Faltam 2 de 3 documentos");
    expect(html).toContain("CNPJ ativo na Receita Federal.");
    expect(html).toContain("Certificado de regularidade do FGTS (CRF)");
    expect(html).toMatch(/<input[^>]+type="checkbox"/);
    expect(html).toMatch(/<input[^>]+type="date"/);
    // As conferências pelo CNPJ.
    expect(html).toContain("CEIS");
  });

  test("exigência lida do TR: a página aponta para o TR, não para o edital", async () => {
    const id = await salvarEdital("checklist-dois-arquivos");
    const TR = {
      titulo: "termo-de-referencia.pdf",
      url: "https://pncp.gov.br/arquivos/2",
    };
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [
        id,
        JSON.stringify({
          ...LIDAS,
          exigencias: LIDAS.exigencias.map((exigencia) =>
            exigencia.documento === "balanco"
              ? { ...exigencia, arquivo: TR }
              : exigencia,
          ),
        }),
      ],
    });

    const { html } = await abrir(`${id}?cnpj=${CNPJ}`);

    expect(html).toContain('href="https://pncp.gov.br/arquivos/2#page=3"');
    expect(html).not.toContain('href="https://pncp.gov.br/arquivos/1#page=3"');
    expect(html).toContain('href="https://pncp.gov.br/arquivos/1#page=2"');
  });

  test("certidão consultada pelo Shoyu: aparece conferida no checklist", async () => {
    const id = await salvarEdital("checklist-certidao", {
      dataEncerramentoProposta: daquiADias(10),
    });
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [id, JSON.stringify(LIDAS)],
    });
    await database.query({
      text: `
        INSERT INTO certidoes (cnpj, documento, code, regular, tipo, validade,
          emissao, codigo, comprovante, preco)
        VALUES ($1, 'certidao_fgts', 200, true, 'negativa',
          (now() + interval '30 days')::date, now()::date, '2026111',
          'https://www.exemplo.com/comprovante', 0.22);
      `,
      values: [CNPJ],
    });

    const { html } = await abrir(`${id}?cnpj=${CNPJ}`);

    expect(html).toContain("Certidão negativa consultada pelo Shoyu");
    expect(html).toContain('href="https://www.exemplo.com/comprovante"');
    // CNPJ e FGTS conferidos; falta só o balanço.
    expect(html).toContain("Faltam 1 de 3 documentos");
  });

  test("ainda sem as exigências: já começa lendo, sem esperar o clique", async () => {
    const id = await salvarEdital("checklist-sem-exigencias");

    const { html } = await abrir(`${id}?cnpj=${CNPJ}`);

    expect(html).toContain("Checklist da EMPRESA DO CHECKLIST LTDA");
    expect(html).toContain("Lendo o edital");
    expect(html).not.toContain("Ler as exigências com IA");
    expect(html).toContain("assim que as exigências do edital forem lidas");
  });

  test("exigências lidas por uma versão antiga: lê de novo sozinho", async () => {
    const id = await salvarEdital("checklist-versao-antiga");
    const { versao, ...antiga } = LIDAS;
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
      values: [id, JSON.stringify(antiga)],
    });

    const { html } = await abrir(`${id}?cnpj=${CNPJ}`);

    expect(html).toContain("Lendo o edital");
    expect(html).not.toContain("Faltam");
  });

  test("sem CNPJ, a leitura continua no botão (ninguém pediu o checklist)", async () => {
    const id = await salvarEdital("checklist-sem-cnpj-botao");

    const { html } = await abrir(id);

    expect(html).toContain("Ler as exigências com IA");
    expect(html).not.toContain("Lendo o edital");
  });

  test("CNPJ que não foi consultado no Shoyu: manda consultar na página inicial", async () => {
    const id = await salvarEdital("checklist-cnpj-desconhecido");

    const { status, html } = await abrir(`${id}?cnpj=11222333000181`);

    expect(status).toBe(200);
    expect(html).toContain("Consulte este CNPJ na página inicial");
    expect(html).not.toContain("Checklist da");
  });

  test("sem CNPJ: sem checklist", async () => {
    const id = await salvarEdital("checklist-sem-cnpj");

    const { html } = await abrir(id);

    expect(html).not.toContain("Checklist da");
    expect(html).not.toContain("Consulte este CNPJ");
  });
});
