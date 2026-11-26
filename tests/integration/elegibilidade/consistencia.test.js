import { urlDeTeste } from "infra/ambiente-de-teste.js";
import database from "infra/database.js";
import edital from "models/edital.js";

// Consistência na fronteira HTTP: um edital suspenso no PNCP com prazo futuro
// não aparece na busca pública, sai das novas Oportunidades com o mesmo status
// do detalhe e conta em situacao_da_compra no /api/v1/status.

const PREFIXO = "teste-consistencia-";
const MARCA = "zzmarcaconsistencia";
const RAMO = "zzconsistenciasaude";
const CNPJ = "ZZCONSISTENC25";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=999999";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function buscarJson(caminho) {
  const resposta = await fetch(`${urlDeTeste()}${caminho}`);

  expect(resposta.status).toBe(200);

  return resposta.json();
}

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeAll(limpar, 30000);
afterAll(limpar);

test("busca, Oportunidades, detalhe e /api/v1/status concordam pela fronteira HTTP: suspenso não é aberto", async () => {
  const statusAntes = await buscarJson("/api/v1/status");

  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome,
        codigo_ibge, ramos)
      VALUES ($1, 'EMPRESA CONSISTENCIA LTDA', 'SP', 'São Paulo',
        '3550308', $2);
    `,
    values: [CNPJ, [RAMO]],
  });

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

  const { rows } = await database.query({
    text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1 RETURNING id;",
    values: [PREFIXO + "suspenso", [RAMO]],
  });
  const id = rows[0].id;

  const [busca, lista, completo, statusDepois] = await Promise.all([
    buscarJson(`/api/v1/editais?palavra=${encodeURIComponent(MARCA)}`),
    buscarJson(`/api/v1/empresas/${CNPJ}/oportunidades`),
    buscarJson(`/api/v1/editais/${id}`),
    buscarJson("/api/v1/status"),
  ]);

  expect(busca.total).toBe(0);
  expect(
    busca.editais.find((e) => e.numero_controle_pncp.startsWith(PREFIXO)),
  ).toBeUndefined();

  const fora = lista.fora_das_novas.find((e) =>
    e.numero_controle_pncp.startsWith(PREFIXO),
  );

  expect(lista.editais).toEqual([]);
  expect(fora?.elegibilidade?.status).toBe("suspensa");
  expect(completo.elegibilidade?.status).toBe("suspensa");
  expect(completo.garantia?.valida).toBe(false);
  expect(fora.elegibilidade.status).toBe(completo.elegibilidade.status);

  const exclusoesAntes =
    statusAntes.qualidade.indicadores.exclusoes.porMotivo.situacao_da_compra;
  const exclusoesDepois =
    statusDepois.qualidade.indicadores.exclusoes.porMotivo.situacao_da_compra;

  expect(exclusoesDepois - exclusoesAntes).toBe(1);
});
