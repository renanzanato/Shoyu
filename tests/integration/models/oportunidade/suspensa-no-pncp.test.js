const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const oportunidade = require("../../../../models/oportunidade.js");

// Caso real: o pregão 07237373000120-1-000084/2025 (Banco do Nordeste,
// contact center) estava "Suspensa" no PNCP (situacaoCompraId 4) e apareceu
// em Novas oportunidades porque o prazo da proposta ainda era futuro. Prazo
// futuro sozinho nunca libera "Aceita nova proposta".

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarOPregaoSuspenso();
}, 30000);

afterAll(limpar);

const NUMERO = "teste-suspensa-07237373000120-1-000084/2025";
const RAMO = "zzsuspensabnb";
const FORTALEZA = "2304400";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function criarOPregaoSuspenso() {
  await edital.salvar({
    numeroControlePNCP: NUMERO,
    objetoCompra:
      "Contratação de empresa especializada em contact center para fornecimento de horas-atividades de atendimento humano.",
    modalidadeId: 6,
    modalidadeNome: "Pregão - Eletrônico",
    situacaoCompraId: 4,
    situacaoCompraNome: "Suspensa",
    dataAberturaProposta: daquiADias(-22),
    // O prazo ainda é futuro: era isso que o deixava no feed.
    dataEncerramentoProposta: daquiADias(3),
    dataAtualizacao: "2026-11-09T08:08:37",
    dataAtualizacaoGlobal: "2026-11-09T08:08:37",
    linkSistemaOrigem:
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/landing?destino=acompanhamento-compra&compra=17908505901022025",
    anoCompra: 2025,
    sequencialCompra: 84,
    orgaoEntidade: {
      cnpj: "07237373000120",
      razaoSocial: "BANCO DO NORDESTE DO BRASIL",
    },
    unidadeOrgao: {
      ufSigla: "CE",
      municipioNome: "Fortaleza",
      codigoIbge: FORTALEZA,
    },
  });

  await database.query({
    text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
    values: [NUMERO, [RAMO]],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO],
  });
}

const EMPRESA = {
  uf_sigla: "CE",
  codigo_ibge: FORTALEZA,
  ramos: [RAMO],
  ufs_de_interesse: [],
  palavras_chave: [],
};

test("suspenso no PNCP com prazo futuro: não aparece em Novas oportunidades", async () => {
  const resultado = await oportunidade.listar(EMPRESA);

  expect(resultado.editais.map((e) => e.numero_controle_pncp)).not.toContain(
    NUMERO,
  );
  expect(resultado.total).toBe(0);
});

test("fica entre os de fora, como licitação suspensa, sem o selo de nova proposta", async () => {
  const resultado = await oportunidade.listar(EMPRESA);
  const suspenso = resultado.foraDasNovas.find(
    (e) => e.numero_controle_pncp === NUMERO,
  );

  expect(suspenso.elegibilidade).toMatchObject({
    status: "suspensa",
    texto: "Licitação suspensa",
  });
  expect(suspenso.elegibilidade.texto).not.toBe("Aceita nova proposta");
});
