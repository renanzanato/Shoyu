// Dados dos testes de ponta a ponta, gravados no banco de testes e apagados
// no fim. Tudo com um ramo e um CNPJ que só existem aqui, para manter o
// cenário previsível e isolado.
const { exigirBancoDeTeste } = require("../ambiente.js");
const { semear } = require("../semear-edital.js");
const database = require("../../infra/database.js");
const edital = require("../../models/edital.js");
const empresa = require("../../models/empresa.js");
const exigencias = require("../../models/exigencias.js");

// CNPJ alfanumérico válido (passa nos dígitos verificadores) que nunca será
// de uma empresa de verdade.
const CNPJ = "ZZE2ETESTE0084";
const RAMO = "zze2esaude";
const PREFIXO = "teste-e2e-";

const OBJETOS = {
  semLeitura: "OBJETO E2E AINDA NAO LIDO",
  jaLido: "OBJETO E2E JA LIDO",
};

// As exigências do edital já lido: o CNPJ o Shoyu confere sozinho; FGTS e
// balanço a empresa precisa ter.
const LIDAS = {
  situacao: "lidas",
  mensagem: null,
  arquivo: {
    titulo: "edital-e2e.pdf",
    url: "https://pncp.gov.br/arquivos/e2e",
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

// Os itens do edital já lido, em andamento (sem resultado, para não tirar
// o edital das Oportunidades): a tabela de preços da proposta e a seção
// Itens do edital aparecem nas fotos.
const ITENS = [
  {
    numeroItem: 1,
    descricao: "LUVA DE PROCEDIMENTO E2E",
    quantidade: 100,
    unidadeMedida: "CX",
    valorUnitarioEstimado: 25,
    valorTotal: 2500,
    situacaoCompraItem: 1,
    temResultado: false,
  },
  {
    numeroItem: 2,
    descricao: "MASCARA CIRURGICA E2E",
    quantidade: 50,
    unidadeMedida: "CX",
    valorUnitarioEstimado: 18.5,
    valorTotal: 925,
    situacaoCompraItem: 1,
    temResultado: false,
  },
];

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function salvarEdital(nome, objeto, prazoEmDias, { itens } = {}) {
  const { id } = await semear(
    {
      numeroControlePNCP: PREFIXO + nome,
      objetoCompra: objeto,
      dataEncerramentoProposta: daquiADias(prazoEmDias),
      dataAtualizacaoGlobal: "2026-11-18T10:00:00",
      anoCompra: 2026,
      sequencialCompra: 1,
      valorTotalEstimado: 1000,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO E2E" },
      unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
    },
    { ramos: [RAMO], detalhesColetados: true, itens },
  );

  return id;
}

async function limpar() {
  exigirBancoDeTeste();
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

// Grava a empresa e os dois editais, mais `outros` editais do mesmo ramo
// (com prazo mais longo, vêm depois na lista). Devolve os ids dos editais e
// a empresa como a rota POST /api/v1/empresas responderia.
async function preparar({ outros = 0 } = {}) {
  exigirBancoDeTeste();
  await limpar();

  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome,
        pode_licitar, situacao_cadastral_nome, porte_id, ramos)
      VALUES ($1, 'EMPRESA E2E LTDA', 'SP', 'CAMPINAS', true, 'ATIVA', 5, $2);
    `,
    values: [CNPJ, [RAMO]],
  });

  // A lista vem pela nota de Encaixe e, no empate, pelo prazo mais curto.
  // Com esses prazos as notas empatam e o sem leitura vem primeiro. O prazo
  // também conta na nota (models/encaixe.js): abaixo de diasViaveis ela
  // cai, e o edital desce na lista. Ache o cartão pelo id
  // (pagina.cartao), não pela posição.
  const semLeitura = await salvarEdital("sem-leitura", OBJETOS.semLeitura, 10);
  const jaLido = await salvarEdital("ja-lido", OBJETOS.jaLido, 20, {
    itens: ITENS,
  });

  await database.query({
    text: "UPDATE editais SET exigencias = $2 WHERE id = $1;",
    values: [jaLido, JSON.stringify(LIDAS)],
  });

  const idsDosOutros = [];

  for (let numero = 1; numero <= outros; numero++) {
    idsDosOutros.push(
      await salvarEdital(`outro-${numero}`, `OBJETO E2E OUTRO ${numero}`, 30),
    );
  }

  const linha = await empresa.buscarPorCnpj(CNPJ);

  return {
    ids: { semLeitura, jaLido },
    idsDosOutros,
    empresa: JSON.parse(JSON.stringify(empresa.paraResposta(linha))),
  };
}

module.exports = { CNPJ, OBJETOS, LIDAS, preparar, limpar };
