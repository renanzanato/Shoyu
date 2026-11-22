const { execSync } = require("node:child_process");
const database = require("../../../infra/database.js");
const edital = require("../../../models/edital.js");
const filtro = require("../../../models/filtro.js");
const oportunidade = require("../../../models/oportunidade.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-consistencia-";
const MARCA = "zzmarcaconsistencia";
const RAMO = "zzconsistenciasaude";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=999999";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function criarEditais() {
  await edital.salvar({
    numeroControlePNCP: PREFIXO + "suspenso",
    objetoCompra: `MATERIAL ${MARCA}`,
    modalidadeId: 6,
    modalidadeNome: "Pregão - Eletrônico",
    situacaoCompraId: 4,
    dataEncerramentoProposta: daquiADias(10),
    dataAtualizacaoGlobal: "2026-11-01T10:00:00",
    linkSistemaOrigem: COMPRAS_GOV,
    anoCompra: 2026,
    sequencialCompra: 1,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: {
      ufSigla: "SP",
      municipioNome: "São Paulo",
      codigoIbge: "3550308",
    },
  });

  await database.query({
    text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + "suspenso", [RAMO]],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

test("busca, oportunidades e detalhe concordam: suspenso não é aberto", async () => {
  const busca = await filtro.buscar(filtro.validar({ palavra: MARCA }));
  const daBusca = busca.editais.find((e) =>
    e.numero_controle_pncp.startsWith(PREFIXO),
  );

  expect(daBusca).toBeUndefined();
  expect(busca.total).toBe(0);

  const lista = await oportunidade.listar({
    uf_sigla: "SP",
    codigo_ibge: "3550308",
    ramos: [RAMO],
    palavras_chave: [],
    ufs_de_interesse: [],
  });
  const fora = lista.foraDasNovas.find((e) =>
    e.numero_controle_pncp.startsWith(PREFIXO),
  );

  expect(fora?.elegibilidade?.status).toBe("suspensa");

  const { rows } = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + "suspenso"],
  });
  const completo = await edital.buscarPorId(rows[0].id);

  expect(completo.elegibilidade?.status).toBe("suspensa");
  expect(fora.elegibilidade.status).toBe(completo.elegibilidade.status);
});
