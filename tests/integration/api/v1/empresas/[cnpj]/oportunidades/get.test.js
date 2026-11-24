import { execSync } from "node:child_process";
import database from "infra/database.js";
import infosimples from "infra/infosimples.js";
import edital from "models/edital.js";
import exigencias from "models/exigencias.js";
import oportunidades from "pages/api/v1/empresas/[cnpj]/oportunidades.js";

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
  await criarEmpresas();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-api-oportunidades-";

// CNPJs alfanuméricos válidos (os dígitos verificadores conferem) que não
// são de empresa nenhuma.
const CNPJ_SAUDE = "ZZTESTEOPOR170";
const CNPJ_SEM_RAMO = "ZZTESTEOPOR250";
const CNPJ_NAO_CADASTRADO = "ZZTESTEPAGI131";

// Ramo que só existe neste teste: os editais de verdade do banco de
// desenvolvimento nunca aparecem aqui.
const SAUDE = "zzapisaude";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

const EDITAIS = [
  { nome: "sp-2d", prazo: 2, uf: "SP" },
  { nome: "sp-10d", prazo: 10, uf: "SP" },
  { nome: "sp-30d", prazo: 30, uf: "SP" },
  { nome: "rj-5d", prazo: 5, uf: "RJ" },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    await edital.salvar({
      numeroControlePNCP: PREFIXO + dados.nome,
      objetoCompra: "MATERIAL HOSPITALAR",
      dataEncerramentoProposta: daquiADias(dados.prazo),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 1,
      valorTotalEstimado: 1000,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: { ufSigla: dados.uf, municipioNome: "Município de teste" },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + dados.nome, [SAUDE]],
    });
  }
}

async function criarEmpresas() {
  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome, ramos)
      VALUES
        ($1, 'EMPRESA DE SAUDE DE TESTE', 'SP', 'SAO PAULO', $3),
        ($2, 'EMPRESA SEM RAMO DE TESTE', 'SP', 'SAO PAULO', '{}');
    `,
    values: [CNPJ_SAUDE, CNPJ_SEM_RAMO, [SAUDE]],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ_SAUDE, CNPJ_SEM_RAMO, CNPJ_NAO_CADASTRADO]],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function chamar(cnpj, parametros = {}, { metodo = "GET" } = {}) {
  const resposta = { status: null, corpo: null, cabecalhos: {} };

  const response = {
    setHeader(nome, valor) {
      resposta.cabecalhos[nome.toLowerCase()] = valor;
      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
  };

  await oportunidades(
    { method: metodo, query: { cnpj, ...parametros } },
    response,
  );

  return resposta;
}

function nomes(corpo) {
  return corpo.editais.map((encontrado) =>
    encontrado.numero_controle_pncp.replace(PREFIXO, ""),
  );
}

test("lista as oportunidades, com total, filtros aplicados e motivo de cada uma", async () => {
  const resposta = await chamar("ZZ.TES.TEO/POR1-70");

  expect(resposta.status).toBe(200);
  // Da maior nota para a menor; no empate (65), o prazo mais próximo.
  expect(nomes(resposta.corpo)).toEqual(["sp-10d", "sp-30d", "sp-2d", "rj-5d"]);
  expect(resposta.corpo.editais.map(({ nota }) => nota)).toEqual([
    65, 65, 60, 45,
  ]);
  expect(resposta.corpo).toMatchObject({
    total: 4,
    pagina: 1,
    por_pagina: 20,
    total_paginas: 1,
    motivo_da_lista_vazia: null,
    // Os que combinam mas a empresa não pode entrar agora
    // (models/elegibilidade.js). Estes editais estão fora do escopo dela.
    fora_das_novas: [],
    filtros: {
      ramos: [SAUDE],
      ufs: [],
      palavras_chave: [],
    },
    empresa: {
      cnpj: CNPJ_SAUDE,
      razao_social: "EMPRESA DE SAUDE DE TESTE",
      uf_sigla: "SP",
    },
  });
  expect(resposta.corpo.editais[0].motivos).toEqual([
    {
      tipo: "ramo",
      descricao: `Seu ramo (${SAUDE}) combina com o objeto do edital`,
    },
    { tipo: "localizacao", descricao: "Edital no seu estado (SP)" },
  ]);
  expect(resposta.corpo.editais[0]).toMatchObject({
    nota: 65,
    detalhamento: { ramo: 40, palavras: 0, localizacao: 15, prazo: 10 },
    objeto_compra: "MATERIAL HOSPITALAR",
    orgao_razao_social: "ÓRGÃO DE TESTE",
    unidade_uf_sigla: "SP",
    valor_total_estimado: 1000,
    ramos: [{ id: SAUDE, nome: null }],
    elegibilidade: null,
    // Fora do escopo das regras ainda se diz o que se sabe da origem: aqui,
    // o PNCP não informa o link da plataforma.
    confirmacao_na_origem: {
      estado: "nao_confirmado",
      motivo: "sem_link",
      descricao:
        "Fase na plataforma de origem não confirmada: o PNCP não informa o link da plataforma de origem.",
      fonte: null,
      confirmadoEm: null,
    },
  });
});

test("filtros opcionais na URL, com a validação da consulta de editais", async () => {
  const resposta = await chamar(CNPJ_SAUDE, { uf: "rj", prazo_dias: "15" });

  expect(resposta.status).toBe(200);
  expect(nomes(resposta.corpo)).toEqual(["rj-5d"]);
  expect(resposta.corpo.filtros).toMatchObject({
    uf: "RJ",
    prazo_dias: 15,
    ufs: ["RJ"],
  });
});

test("filtro inválido: 400 com a explicação", async () => {
  const resposta = await chamar(CNPJ_SAUDE, { prazo_dias: "999", cor: "azul" });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.detalhes.map(({ filtro }) => filtro)).toEqual([
    "cor",
    "prazo_dias",
  ]);
});

test("paginação", async () => {
  const resposta = await chamar(CNPJ_SAUDE, { pagina: "2", por_pagina: "2" });

  expect(resposta.status).toBe(200);
  expect(nomes(resposta.corpo)).toEqual(["sp-2d", "rj-5d"]);
  expect(resposta.corpo).toMatchObject({
    total: 4,
    pagina: 2,
    por_pagina: 2,
    total_paginas: 2,
  });
});

test("por_pagina no máximo 50", async () => {
  const resposta = await chamar(CNPJ_SAUDE, { por_pagina: "51" });

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.detalhes[0].filtro).toBe("por_pagina");
});

test("empresa sem ramo e sem palavra-chave: lista vazia com o motivo", async () => {
  const resposta = await chamar(CNPJ_SEM_RAMO);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo.total).toBe(0);
  expect(resposta.corpo.editais).toEqual([]);
  expect(resposta.corpo.motivo_da_lista_vazia).toEqual(
    expect.stringContaining("não tem ramo nem palavra-chave"),
  );
});

test("empresa não cadastrada: 404", async () => {
  const resposta = await chamar(CNPJ_NAO_CADASTRADO);

  expect(resposta.status).toBe(404);
  expect(resposta.corpo.erro).toBe(
    "Empresa não cadastrada. Cadastre pelo POST /api/v1/empresas.",
  );
});

test("CNPJ inválido: 400", async () => {
  const resposta = await chamar("12345678000100");

  expect(resposta.status).toBe(400);
  expect(resposta.corpo.erro).toEqual(expect.stringContaining("inválido"));
});

test("outro método: 405", async () => {
  const resposta = await chamar(CNPJ_SAUDE, {}, { metodo: "POST" });

  expect(resposta.status).toBe(405);
  expect(resposta.cabecalhos.allow).toBe("GET");
});

describe("o que o card precisa para dizer quantos documentos faltam", () => {
  const EXIGENCIA = {
    categoria: "fiscal",
    documento: "certidao_fgts",
    descricao: "Regularidade com o FGTS.",
    trecho: "prova de regularidade relativa ao FGTS",
    pagina: 2,
  };

  async function guardarExigencias(nome, exigencias) {
    await database.query({
      text: "UPDATE editais SET exigencias = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + nome, JSON.stringify(exigencias)],
    });
  }

  afterEach(async () => {
    await database.query({
      text: "UPDATE editais SET exigencias = NULL WHERE numero_controle_pncp LIKE $1;",
      values: [PREFIXO + "%"],
    });
  });

  test("edital já lido: as exigências só com documento, categoria e descrição", async () => {
    await guardarExigencias("sp-10d", {
      situacao: "lidas",
      mensagem: null,
      arquivo: {
        titulo: "edital.pdf",
        url: "https://pncp.gov.br/a",
        no_zip: null,
      },
      exigencias: [EXIGENCIA],
      modelo: "modelo-de-teste",
      lidas_em: "2026-11-18T12:00:00.000Z",
      versao: exigencias.VERSAO,
    });

    const { corpo } = await chamar(CNPJ_SAUDE);
    const porNome = Object.fromEntries(
      corpo.editais.map((encontrado) => [
        encontrado.numero_controle_pncp.replace(PREFIXO, ""),
        encontrado,
      ]),
    );

    expect(porNome["sp-10d"].exigencias).toEqual([
      {
        categoria: "fiscal",
        documento: "certidao_fgts",
        descricao: "Regularidade com o FGTS.",
      },
    ]);
    expect(porNome["sp-30d"].exigencias).toBeNull();
  });

  test.each([
    ["lido por uma versão antiga", { versao: undefined }],
    [
      "que não trouxe exigências",
      { situacao: "sem_exigencias", exigencias: [] },
    ],
  ])("edital %s: null (o card não mostra a conta)", async (_, campos) => {
    await guardarExigencias("sp-10d", {
      situacao: "lidas",
      exigencias: [EXIGENCIA],
      versao: exigencias.VERSAO,
      ...campos,
    });

    const { corpo } = await chamar(CNPJ_SAUDE);
    const encontrado = corpo.editais.find((e) =>
      e.numero_controle_pncp.endsWith("sp-10d"),
    );

    expect(encontrado.exigencias).toBeNull();
  });

  test("traz as certidões da empresa já consultadas", async () => {
    const { corpo } = await chamar(CNPJ_SAUDE);

    expect(corpo.certidoes).toEqual({});
  });

  // A página inicial consulta as certidões assim que acha a empresa, sem
  // esperar a pessoa abrir um edital.
  describe("consultar_certidoes", () => {
    afterEach(() => jest.restoreAllMocks());

    test("falta certidão válida: true", async () => {
      jest.spyOn(infosimples, "configurada").mockReturnValue(true);

      const { corpo } = await chamar(CNPJ_SAUDE);

      expect(corpo.consultar_certidoes).toBe(true);
    });

    test("sem o token da Infosimples: false", async () => {
      jest.spyOn(infosimples, "configurada").mockReturnValue(false);

      const { corpo } = await chamar(CNPJ_SAUDE);

      expect(corpo.consultar_certidoes).toBe(false);
    });
  });
});
