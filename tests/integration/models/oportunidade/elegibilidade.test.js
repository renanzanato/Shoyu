const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const arquivo = require("../../../../models/arquivo.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const oportunidade = require("../../../../models/oportunidade.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-elegibilidade-";
// Ramo que só existe aqui: os editais de verdade do banco não aparecem.
const RAMO = "zzelegsaude";
const SAO_PAULO = "3550308";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=99999905000012026";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Todos com encaixe alto (ramo + município + prazo longo) e no escopo
// (pregão eletrônico no Compras.gov.br), menos os de outro portal.
const EDITAIS = [
  { nome: "aberto" },
  {
    nome: "convocados",
    informacao:
      "Prazo para envio da proposta ajustada pelo licitante convocado.",
  },
  { nome: "suspenso", situacao: 4 },
  { nome: "revogado", situacao: 2 },
  {
    nome: "pre-qualificacao",
    informacao: "Participam somente as empresas pré-qualificadas.",
  },
  {
    nome: "reabertura-sem-confirmacao",
    avisos: [
      {
        sequencialDocumento: 1,
        titulo: "Aviso de reabertura",
        url: "https://pncp.gov.br/aviso-reabertura",
        // Depois da última atualização do edital (dataAtualizacao).
        dataPublicacaoPncp: "2026-11-18T12:00:00",
      },
    ],
  },
  {
    nome: "outro-portal",
    link: "https://www.portaldecompraspublicas.com.br/processos/1",
    informacao: "Proposta ajustada somente pelo licitante convocado.",
  },
  // Em qualquer portal: a disputa já aconteceu (item com resultado no
  // PNCP), ou o prazo diz "aberto" há anos (data digitada errada).
  {
    nome: "ja-disputado",
    link: "https://www.portaldecompraspublicas.com.br/processos/2",
    itens: [
      { numeroItem: 1, descricao: "Dipirona", temResultado: true },
      { numeroItem: 2, descricao: "Paracetamol", temResultado: false },
    ],
  },
  {
    nome: "data-errada",
    link: "https://www.portaldecompraspublicas.com.br/processos/3",
    abertura: "2024-07-02T17:00:00",
  },
  { nome: "abertura-no-futuro", aberturaEmDias: 5 },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    const numero = PREFIXO + dados.nome;

    await edital.salvar({
      numeroControlePNCP: numero,
      objetoCompra: "MEDICAMENTOS",
      informacaoComplementar: dados.informacao ?? null,
      modalidadeId: 6,
      modalidadeNome: "Pregão - Eletrônico",
      situacaoCompraId: dados.situacao ?? 1,
      dataAberturaProposta:
        dados.aberturaEmDias !== undefined
          ? daquiADias(dados.aberturaEmDias)
          : (dados.abertura ?? daquiADias(-5)),
      dataEncerramentoProposta: daquiADias(30),
      dataAtualizacao: "2026-11-01T10:00:00",
      dataAtualizacaoGlobal: "2026-11-01T10:00:00",
      linkSistemaOrigem: dados.link ?? COMPRAS_GOV,
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: {
        ufSigla: "SP",
        municipioNome: "São Paulo",
        codigoIbge: SAO_PAULO,
      },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [numero, [RAMO]],
    });

    if (dados.avisos) await arquivo.substituirDoEdital(numero, dados.avisos);
    if (dados.itens) await item.substituirDoEdital(numero, dados.itens);
  }
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

const EMPRESA = {
  uf_sigla: "SP",
  codigo_ibge: SAO_PAULO,
  ramos: [RAMO],
  ufs_de_interesse: [],
  palavras_chave: [],
};

function nome(encontrado) {
  return encontrado.numero_controle_pncp.replace(PREFIXO, "");
}

test("Novas oportunidades: só o aberto para nova proposta e o que está fora do escopo", async () => {
  const resultado = await oportunidade.listar(EMPRESA);

  expect(resultado.editais.map(nome).sort()).toEqual([
    "aberto",
    "outro-portal",
  ]);
  expect(resultado.total).toBe(2);
});

test("o aberto leva a decisão com o motivo e a fonte", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const aberto = resultado.editais.find((e) => nome(e) === "aberto");

  expect(aberto.nota).toBeGreaterThanOrEqual(70);
  expect(aberto.elegibilidade).toEqual({
    status: "aberto",
    texto: "Aberto para nova proposta",
    motivo: expect.stringMatching(/recebimento de propostas vai até/),
    fonte: {
      nome: "PNCP",
      link: "https://pncp.gov.br/app/editais/46374500000194/2026/1",
    },
    trecho: null,
    portal: COMPRAS_GOV,
    // Aberto pelo PNCP, sem dizer que a plataforma confirmou: o Shoyu não
    // lê a fase no Compras.gov.br (docs/fase-na-origem.md).
    origem: {
      estado: "nao_confirmado",
      descricao:
        "Fase na plataforma de origem não confirmada (Compras.gov.br): o Shoyu ainda não lê a fase nesta plataforma.",
      fonte: null,
      confirmadoEm: null,
      motivo: "sem_integracao",
    },
  });
});

test("fora do escopo (outro portal): segue como antes, sem decisão", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const outro = resultado.editais.find((e) => nome(e) === "outro-portal");

  expect(outro.elegibilidade).toBeNull();
});

test("os que ficaram de fora, cada um com a situação e o motivo", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const fora = Object.fromEntries(
    resultado.foraDasNovas.map((e) => [nome(e), e.elegibilidade.status]),
  );

  expect(fora).toEqual({
    convocados: "restrito_a_convocados",
    suspenso: "suspensa",
    revogado: "prazo_encerrado",
    "pre-qualificacao": "pre_qualificacao_a_confirmar",
    "reabertura-sem-confirmacao": "nao_confirmado",
    "ja-disputado": "prazo_encerrado",
    "data-errada": "nao_confirmado",
    "abertura-no-futuro": "prazo_encerrado",
  });

  const convocados = resultado.foraDasNovas.find(
    (e) => nome(e) === "convocados",
  );
  expect(convocados).toEqual({
    id: expect.any(String),
    numero_controle_pncp: PREFIXO + "convocados",
    objeto_compra: "MEDICAMENTOS",
    resumo: null,
    nota: expect.any(Number),
    elegibilidade: expect.objectContaining({
      texto: "Restrito a convocados",
      trecho: "Prazo para envio da proposta ajustada pelo licitante convocado.",
    }),
  });
  // Alto encaixe, e mesmo assim fora.
  expect(convocados.nota).toBeGreaterThanOrEqual(70);
});

test("o item com resultado no PNCP tira o edital das novas, em qualquer portal", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const disputado = resultado.foraDasNovas.find(
    (e) => nome(e) === "ja-disputado",
  );

  expect(disputado.elegibilidade.motivo).toBe(
    "O PNCP já tem resultado para 1 item desta licitação: a disputa já aconteceu.",
  );
});

test("o aviso de reabertura entra como fonte", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const reabertura = resultado.foraDasNovas.find(
    (e) => nome(e) === "reabertura-sem-confirmacao",
  );

  expect(reabertura.elegibilidade.fonte.link).toBe(
    "https://pncp.gov.br/aviso-reabertura",
  );
  expect(reabertura.elegibilidade.trecho).toBe("Aviso de reabertura");
});
