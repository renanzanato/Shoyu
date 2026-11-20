// Os documentos que a empresa guarda no Shoyu (tela /documentos). Para
// mudar a lista, é só mexer aqui:
// - tipo: a mesma chave do checklist dos editais (models/documentos.js);
// - nome: como aparece na tela;
// - temValidade: a pessoa informa a data de validade ao enviar;
// - comoObter: { site } (o endereço oficial, quando é um só para o Brasil
//   todo) ou { passos } (o passo a passo que o Shoyu mostra em
//   /documentos/como-obter/<tipo>).
// Roda também no navegador.

const DOCUMENTOS_DA_EMPRESA = [
  {
    tipo: "certidao_federal",
    nome: "Certidão federal (Receita Federal e PGFN)",
    temValidade: true,
    comoObter: {
      site: "https://servicos.receitafederal.gov.br/servico/certidoes/#/home/cnpj",
    },
  },
  {
    tipo: "certidao_fgts",
    nome: "Certificado de regularidade do FGTS (CRF)",
    temValidade: true,
    comoObter: {
      site: "https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf",
    },
  },
  {
    tipo: "certidao_trabalhista",
    nome: "Certidão negativa de débitos trabalhistas (CNDT)",
    temValidade: true,
    comoObter: { site: "https://cndt-certidao.tst.jus.br/inicio.faces" },
  },
  {
    tipo: "certidao_estadual",
    nome: "Certidão de tributos estaduais",
    temValidade: true,
    comoObter: {
      passos: [
        "Entre no site da Secretaria da Fazenda (Sefaz) do estado da sede da empresa.",
        'Procure por "certidão negativa de débitos" ou "certidão de regularidade fiscal".',
        "Informe o CNPJ e emita a certidão. Em geral sai na hora e de graça.",
        "Se aparecer pendência, regularize na Sefaz antes de participar de licitações.",
      ],
    },
  },
  {
    tipo: "certidao_municipal",
    nome: "Certidão de tributos municipais",
    temValidade: true,
    comoObter: {
      passos: [
        "Entre no site da prefeitura da cidade da sede da empresa.",
        'Procure por "certidão negativa de débitos" ou "certidão de tributos mobiliários".',
        "Informe o CNPJ ou a inscrição municipal e emita a certidão.",
        "Algumas prefeituras só emitem no balcão: ligue antes para saber.",
      ],
    },
  },
  {
    tipo: "certidao_falencia",
    nome: "Certidão negativa de falência e recuperação judicial",
    temValidade: true,
    comoObter: {
      passos: [
        "Entre no site do Tribunal de Justiça do estado da sede da empresa.",
        'Procure por "certidões" e escolha a de falência, concordata e recuperação judicial.',
        "Informe o CNPJ e a razão social. Alguns tribunais mandam a certidão por e-mail em alguns dias.",
        "Se a certidão não trouxer validade, os editais costumam aceitar as emitidas nos últimos 90 dias.",
      ],
    },
  },
  {
    tipo: "balanco",
    nome: "Balanço patrimonial e demonstrações contábeis",
    temValidade: false,
    comoObter: {
      passos: [
        "Peça ao contador o balanço do último exercício, assinado por ele e pelo responsável da empresa.",
        "Peça também os termos de abertura e encerramento do livro diário, que muitos editais exigem.",
        "Quem entrega a ECD pelo Sped pode usar o recibo de entrega junto com o balanço.",
        "O balanço do ano anterior vale até o fim de abril (ou de maio, para quem entrega a ECD).",
      ],
    },
  },
  {
    tipo: "contrato_social",
    nome: "Contrato social, estatuto ou CCMEI",
    temValidade: false,
    comoObter: {
      passos: [
        "Sociedades: peça a certidão simplificada e a cópia do contrato social na Junta Comercial do estado.",
        "Use a última alteração consolidada, que reúne todas as mudanças.",
        "MEI: emita o CCMEI no Portal do Empreendedor (gov.br/mei).",
        "Associações e cooperativas: use o estatuto registrado em cartório e a ata da eleição da diretoria.",
      ],
    },
  },
  {
    tipo: "atestado_capacidade",
    nome: "Atestado de capacidade técnica",
    temValidade: false,
    comoObter: {
      passos: [
        "Peça a um cliente (empresa ou órgão público) para quem você já forneceu algo parecido com o que o edital pede.",
        "O atestado deve trazer o que foi fornecido, a quantidade, o período e os dados de quem assina.",
        "Precisa estar em papel timbrado do cliente e assinado.",
        "Junte vários: cada edital pede quantidades e serviços diferentes.",
      ],
    },
  },
];

const POR_TIPO = new Map(
  DOCUMENTOS_DA_EMPRESA.map((documento) => [documento.tipo, documento]),
);

function buscar(tipo) {
  return POR_TIPO.get(tipo) ?? null;
}

// O endereço do botão "Como obter".
function linkComoObter(documento) {
  return documento.comoObter.site ?? `/documentos/como-obter/${documento.tipo}`;
}

exports.DOCUMENTOS_DA_EMPRESA = DOCUMENTOS_DA_EMPRESA;
exports.buscar = buscar;
exports.linkComoObter = linkComoObter;
