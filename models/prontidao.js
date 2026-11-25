// Catálogo único de documentos e regras puras de Prontidão (checklist de
// editais, situação de documentos da empresa hoje, certidões automáticas,
// marcações e normalização de versão de exigências).
//
// Roda tanto no servidor quanto no navegador: sem banco, sem rede e sem
// importar infra/.

const CATEGORIAS = {
  juridica: "Documentos da empresa",
  fiscal: "Certidões e regularidade fiscal",
  tecnica: "Capacidade técnica",
  economica: "Situação financeira",
  proposta: "Proposta, amostras e declarações",
};

// Versão da leitura de exigências do edital (models/exigencias.js).
// 2: cada exigência aponta um documento deste catálogo.
// 3: junta exigências de todos os arquivos candidatos, cada uma com seu arquivo.
const VERSAO_DAS_EXIGENCIAS = 3;

// Limite de tamanho do PDF enviado na aba Documentos (5 MB).
const TAMANHO_MAXIMO_DO_PDF = 5 * 1024 * 1024;

// Quantos dias antes do vencimento um documento passa a "vence em breve".
const DIAS_DE_AVISO = 15;

const TEXTOS_DA_SITUACAO = {
  valida: "Válida",
  vence_em_breve: "Vence em breve",
  vencida: "Vencida",
  faltando: "Faltando",
};

const DIA_EM_MS = 24 * 60 * 60 * 1000;
const FORMATO_DE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const LIMITE_DE_MARCACOES = 500;
const LIMITE_DA_DESCRICAO = 500;
const PENDENTES = new Set(["falta", "vencido", "problema"]);
const PORTES_ME_EPP = new Set([1, 3]);

const TIPOS_DE_CERTIDAO = {
  negativa: "Certidão negativa",
  positiva_com_efeito_de_negativa:
    "Certidão positiva com efeito de negativa (vale para licitar)",
  positiva: "Certidão positiva",
};

function definirDocumento(tipo, definicao) {
  return {
    tipo,
    nome: definicao.nome,
    categoria: definicao.categoria,
    temValidade: Boolean(definicao.temValidade),
    automatica: Boolean(definicao.automatica),
    conferido: Boolean(definicao.conferido),
    preparar: Boolean(definicao.preparar),
    ordemNaEmpresa: definicao.ordemNaEmpresa ?? null,
    comoObter: definicao.comoObter ?? null,
  };
}

// Definição canônica na ordem de exibição dentro de cada categoria do
// checklist. Os documentos que a empresa guarda em PDF no painel definem
// `ordemNaEmpresa` e `comoObter`.
const DEFINICOES_DO_CATALOGO = [
  [
    "contrato_social",
    {
      nome: "Contrato social, estatuto ou CCMEI",
      categoria: "juridica",
      ordemNaEmpresa: 8,
      comoObter: {
        passos: [
          "Sociedades: peça a certidão simplificada e a cópia do contrato social na Junta Comercial do estado.",
          "Use a última alteração consolidada, que reúne todas as mudanças.",
          "MEI: emita o CCMEI no Portal do Empreendedor (gov.br/mei).",
          "Associações e cooperativas: use o estatuto registrado em cartório e a ata da eleição da diretoria.",
        ],
      },
    },
  ],
  [
    "documentos_dos_socios",
    {
      nome: "Documentos dos sócios, administradores e procuração",
      categoria: "juridica",
    },
  ],
  [
    "cnpj",
    {
      nome: "Inscrição no CNPJ",
      categoria: "fiscal",
      conferido: true,
    },
  ],
  [
    "inscricao_estadual_municipal",
    {
      nome: "Inscrição estadual ou municipal",
      categoria: "fiscal",
    },
  ],
  [
    "certidao_federal",
    {
      nome: "Certidão federal (Receita Federal e PGFN)",
      categoria: "fiscal",
      temValidade: true,
      automatica: true,
      ordemNaEmpresa: 1,
      comoObter: {
        site: "https://servicos.receitafederal.gov.br/servico/certidoes/#/home/cnpj",
      },
    },
  ],
  [
    "certidao_estadual",
    {
      nome: "Certidão de tributos estaduais",
      categoria: "fiscal",
      temValidade: true,
      ordemNaEmpresa: 4,
      comoObter: {
        passos: [
          "Entre no site da Secretaria da Fazenda (Sefaz) do estado da sede da empresa.",
          'Procure por "certidão negativa de débitos" ou "certidão de regularidade fiscal".',
          "Informe o CNPJ e emita a certidão. Em geral sai na hora e de graça.",
          "Se aparecer pendência, regularize na Sefaz antes de participar de licitações.",
        ],
      },
    },
  ],
  [
    "certidao_municipal",
    {
      nome: "Certidão de tributos municipais",
      categoria: "fiscal",
      temValidade: true,
      ordemNaEmpresa: 5,
      comoObter: {
        passos: [
          "Entre no site da prefeitura da cidade da sede da empresa.",
          'Procure por "certidão negativa de débitos" ou "certidão de tributos mobiliários".',
          "Informe o CNPJ ou a inscrição municipal e emita a certidão.",
          "Algumas prefeituras só emitem no balcão: ligue antes para saber.",
        ],
      },
    },
  ],
  [
    "certidao_fgts",
    {
      nome: "Certificado de regularidade do FGTS (CRF)",
      categoria: "fiscal",
      temValidade: true,
      automatica: true,
      ordemNaEmpresa: 2,
      comoObter: {
        site: "https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf",
      },
    },
  ],
  [
    "certidao_trabalhista",
    {
      nome: "Certidão negativa de débitos trabalhistas (CNDT)",
      categoria: "fiscal",
      temValidade: true,
      automatica: true,
      ordemNaEmpresa: 3,
      comoObter: { site: "https://cndt-certidao.tst.jus.br/inicio.faces" },
    },
  ],
  [
    "certidao_falencia",
    {
      nome: "Certidão negativa de falência e recuperação judicial",
      categoria: "economica",
      temValidade: true,
      ordemNaEmpresa: 6,
      comoObter: {
        passos: [
          "Entre no site do Tribunal de Justiça do estado da sede da empresa.",
          'Procure por "certidões" e escolha a de falência, concordata e recuperação judicial.',
          "Informe o CNPJ e a razão social. Alguns tribunais mandam a certidão por e-mail em alguns dias.",
          "Se a certidão não trouxer validade, os editais costumam aceitar as emitidas nos últimos 90 dias.",
        ],
      },
    },
  ],
  [
    "balanco",
    {
      nome: "Balanço patrimonial e demonstrações contábeis",
      categoria: "economica",
      ordemNaEmpresa: 7,
      comoObter: {
        passos: [
          "Peça ao contador o balanço do último exercício, assinado por ele e pelo responsável da empresa.",
          "Peça também os termos de abertura e encerramento do livro diário, que muitos editais exigem.",
          "Quem entrega a ECD pelo Sped pode usar o recibo de entrega junto com o balanço.",
          "O balanço do ano anterior vale até o fim de abril (ou de maio, para quem entrega a ECD).",
        ],
      },
    },
  ],
  [
    "atestado_capacidade",
    {
      nome: "Atestado de capacidade técnica",
      categoria: "tecnica",
      ordemNaEmpresa: 9,
      comoObter: {
        passos: [
          "Peça a um cliente (empresa ou órgão público) para quem você já forneceu algo parecido com o que o edital pede.",
          "O atestado deve trazer o que foi fornecido, a quantidade, o período e os dados de quem assina.",
          "Precisa estar em papel timbrado do cliente e assinado.",
          "Junte vários: cada edital pede quantidades e serviços diferentes.",
        ],
      },
    },
  ],
  [
    "registro_conselho",
    {
      nome: "Registro em conselho profissional (CREA, CRA, CRF...)",
      categoria: "tecnica",
      temValidade: true,
    },
  ],
  [
    "alvaras",
    {
      nome: "Alvarás e licenças (funcionamento, sanitário, ambiental)",
      categoria: "tecnica",
      temValidade: true,
    },
  ],
  [
    "equipe_tecnica",
    {
      nome: "Equipe técnica e comprovação de vínculo",
      categoria: "tecnica",
    },
  ],
  [
    "visita_tecnica",
    {
      nome: "Visita técnica ou declaração de conhecimento do local",
      categoria: "tecnica",
      preparar: true,
    },
  ],
  [
    "declaracoes",
    {
      nome: "Declarações assinadas pela empresa",
      categoria: "proposta",
      preparar: true,
    },
  ],
  [
    "proposta",
    {
      nome: "Proposta de preço e os dados dela",
      categoria: "proposta",
      preparar: true,
    },
  ],
  [
    "amostra",
    {
      nome: "Amostra ou catálogo do produto",
      categoria: "proposta",
    },
  ],
  [
    "garantia",
    {
      nome: "Garantia da proposta",
      categoria: "proposta",
      preparar: true,
    },
  ],
  [
    "outro",
    {
      nome: "Outros documentos",
      categoria: "proposta",
    },
  ],
];

const DOCUMENTOS = Object.fromEntries(
  DEFINICOES_DO_CATALOGO.map(([tipo, definicao]) => [
    tipo,
    definirDocumento(tipo, definicao),
  ]),
);

const DOCUMENTOS_DA_EMPRESA = Object.values(DOCUMENTOS)
  .filter((documento) => documento.ordemNaEmpresa !== null)
  .sort((a, b) => a.ordemNaEmpresa - b.ordemNaEmpresa);

const DA_EMPRESA_POR_TIPO = new Map(
  DOCUMENTOS_DA_EMPRESA.map((documento) => [documento.tipo, documento]),
);

const CERTIDOES_AUTOMATICAS = DOCUMENTOS_DA_EMPRESA.filter(
  (documento) => documento.automatica,
).map(({ tipo }) => tipo);

const ORDEM_DAS_CATEGORIAS = Object.keys(CATEGORIAS);
const ORDEM_DOS_DOCUMENTOS = Object.keys(DOCUMENTOS);

function buscarDocumentoDaEmpresa(tipo) {
  return DA_EMPRESA_POR_TIPO.get(tipo) ?? null;
}

// Endereço do botão "Como obter" / "Renovar" na aba Documentos.
function linkComoObter(documento) {
  if (!documento?.comoObter) return null;

  return documento.comoObter.site ?? `/documentos/como-obter/${documento.tipo}`;
}

// A data (AAAA-MM-DD) em Brasília, fuso de referência dos prazos e certidões.
function dataEmBrasilia(momento) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date(momento));
}

function dataBrasileira(data) {
  if (!data) return "—";
  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

function dataValida(texto) {
  if (typeof texto !== "string" || !FORMATO_DE_DATA.test(texto)) return false;

  const data = new Date(`${texto}T00:00:00Z`);

  return (
    !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === texto
  );
}

// Dias de calendário entre duas datas AAAA-MM-DD (sem deslocamento de fuso).
function diasEntre(de, ate) {
  return Math.round((Date.parse(ate) - Date.parse(de)) / DIA_EM_MS);
}

// Situação de um documento da empresa hoje (aba Documentos):
// "faltando", "valida", "vence_em_breve" (até DIAS_DE_AVISO dias) ou "vencida".
// A certidão que vence hoje ainda vale hoje (dias no fuso de Brasília).
function calcularSituacao(documento, hoje) {
  if (!documento) return "faltando";
  if (!documento.validade) return "valida";

  const faltam = diasEntre(dataEmBrasilia(hoje), documento.validade);

  if (faltam < 0) return "vencida";
  if (faltam <= DIAS_DE_AVISO) return "vence_em_breve";

  return "valida";
}

function resumirSituacoes(situacoes) {
  const contagem = { valida: 0, vence_em_breve: 0, vencida: 0, faltando: 0 };

  for (const situacao of situacoes) contagem[situacao] += 1;

  return contagem;
}

// Monta um item da aba Documentos combinando o PDF guardado e a certidão
// automática consultada pelo Shoyu (quando regular, prevalece sobre o PDF).
function montarDocumentoDaEmpresa(
  documento,
  { enviado = null, certidao = null, hoje = new Date() } = {},
) {
  const consultada =
    certidao?.situacao === "regular"
      ? { validade: certidao.validade, comprovante: certidao.comprovante }
      : null;

  return {
    tipo: documento.tipo,
    nome: documento.nome,
    temValidade: documento.temValidade,
    comoObter: linkComoObter(documento),
    enviado,
    ...(consultada ? { consultada } : {}),
    situacao: calcularSituacao(consultada ?? enviado, hoje),
  };
}

// Monta a lista completa dos documentos da empresa e o resumo das situações.
function montarListaDaEmpresa({
  enviadosPorTipo = new Map(),
  certidoes = {},
  hoje = new Date(),
} = {}) {
  const documentos = DOCUMENTOS_DA_EMPRESA.map((documento) =>
    montarDocumentoDaEmpresa(documento, {
      enviado: enviadosPorTipo.get(documento.tipo) ?? null,
      certidao: certidoes[documento.tipo] ?? null,
      hoje,
    }),
  );

  return {
    documentos,
    resumo: resumirSituacoes(documentos.map(({ situacao }) => situacao)),
  };
}

// Projeta exigências guardadas para a contagem de pendências na lista de
// Oportunidades, ou null se ainda não foram lidas na versão atual.
function exigenciasParaLista(guardado) {
  if (
    guardado?.versao !== VERSAO_DAS_EXIGENCIAS ||
    guardado.situacao !== "lidas"
  ) {
    return null;
  }

  return guardado.exigencias.map(({ categoria, documento, descricao }) => ({
    categoria,
    documento,
    descricao,
  }));
}

class ErroMarcadosInvalidos extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroMarcadosInvalidos";
  }
}

function chaveDeMarcacaoValida(chave) {
  if (typeof chave !== "string") return false;
  if (Object.hasOwn(DOCUMENTOS, chave)) return true;

  const descricao = chave.startsWith("outro:") ? chave.slice(6) : "";

  return descricao.trim() !== "" && descricao.length <= LIMITE_DA_DESCRICAO;
}

function marcacaoEstritaValida(marcacao) {
  if (!marcacao || typeof marcacao !== "object" || Array.isArray(marcacao)) {
    return false;
  }

  const campos = Object.keys(marcacao).sort();

  return (
    campos.join(",") === "tem,validade" &&
    typeof marcacao.tem === "boolean" &&
    (marcacao.validade === null || dataValida(marcacao.validade))
  );
}

// Valida { [chave]: { tem, validade } } recebido pela API. Lança
// ErroMarcadosInvalidos com o motivo.
function validarMarcados(marcados) {
  if (!marcados || typeof marcados !== "object" || Array.isArray(marcados)) {
    throw new ErroMarcadosInvalidos("As marcações precisam ser um objeto.");
  }

  const chaves = Object.keys(marcados);

  if (chaves.length > LIMITE_DE_MARCACOES) {
    throw new ErroMarcadosInvalidos(
      `No máximo ${LIMITE_DE_MARCACOES} documentos marcados.`,
    );
  }

  for (const chave of chaves) {
    if (!chaveDeMarcacaoValida(chave)) {
      throw new ErroMarcadosInvalidos(`Documento desconhecido: ${chave}.`);
    }

    if (!marcacaoEstritaValida(marcados[chave])) {
      throw new ErroMarcadosInvalidos(
        `Marcação inválida em ${chave}: precisa de { tem, validade (AAAA-MM-DD ou null) }.`,
      );
    }
  }

  return marcados;
}

// Filtra e normaliza marcações vindas do navegador (localStorage) antes de
// migrá-las para o servidor, descartando entradas inválidas sem lançar erro.
function normalizarMarcados(marcados) {
  if (!marcados || typeof marcados !== "object" || Array.isArray(marcados)) {
    return {};
  }

  const limpos = {};

  for (const [chave, entrada] of Object.entries(marcados)) {
    if (Object.keys(limpos).length >= LIMITE_DE_MARCACOES) break;
    if (!chaveDeMarcacaoValida(chave)) continue;
    if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
      continue;
    }
    if (typeof entrada.tem !== "boolean") continue;

    limpos[chave] = {
      tem: entrada.tem,
      validade: dataValida(entrada.validade) ? entrada.validade : null,
    };
  }

  return limpos;
}

// Une marcações manuais e marcações vindas de PDFs enviados (os PDFs prevalecem).
function unirMarcados(marcadosManuais = {}, marcadosDePdfs = {}) {
  return { ...marcadosManuais, ...marcadosDePdfs };
}

// Aplica um PDF recém-enviado sobre o estado atual de marcações (puro, para
// uso em setState funcional otimista).
function aplicarDocumentoEnviado(marcados, tipo, validade) {
  const documento = buscarDocumentoDaEmpresa(tipo);
  const validadeEfetiva =
    documento?.temValidade && dataValida(validade) ? validade : null;

  return {
    ...marcados,
    [tipo]: { tem: true, validade: validadeEfetiva },
  };
}

// Reverte apenas a marcação de `tipo` para o estado anterior `antes`,
// preservando alterações concorrentes nos demais documentos.
function reverterMarcacao(atual, antes, tipo) {
  if (antes && Object.hasOwn(antes, tipo)) {
    return { ...atual, [tipo]: antes[tipo] };
  }

  const { [tipo]: _, ...resto } = atual;

  return resto;
}

// A marcação da empresa para o documento no checklist, ou null se ausente ou
// fora do formato.
function marcacaoParaChecklist(marcados, documento) {
  const marcado = marcados?.[documento];

  if (!marcado || typeof marcado !== "object" || marcado.tem !== true) {
    return null;
  }

  return {
    validade: FORMATO_DE_DATA.test(marcado.validade ?? "")
      ? marcado.validade
      : null,
  };
}

function situacaoDoCnpj(empresa) {
  if (empresa?.pode_licitar) {
    return {
      situacao: "conferido",
      detalhe: "CNPJ ativo na Receita Federal.",
    };
  }

  return {
    situacao: "problema",
    detalhe: `A empresa está ${empresa?.situacao_cadastral_nome ?? "sem situação informada"} na Receita Federal.`,
  };
}

function situacaoMarcada(documento, marcados, referencia) {
  const marcado = marcacaoParaChecklist(marcados, documento);

  if (marcado === null) {
    return {
      situacao: DOCUMENTOS[documento]?.preparar ? "preparar" : "falta",
      detalhe: null,
      validade: null,
    };
  }

  if (marcado.validade !== null && marcado.validade < referencia) {
    return {
      situacao: "vencido",
      detalhe: `Vale até ${dataBrasileira(marcado.validade)}, antes do prazo da proposta. Tire uma nova.`,
      validade: marcado.validade,
    };
  }

  return { situacao: "tenho", detalhe: null, validade: marcado.validade };
}

function situacaoDaCertidao(certidao, referencia) {
  const tipo = TIPOS_DE_CERTIDAO[certidao.tipo] ?? "Certidão";

  if (certidao.situacao !== "regular") {
    return {
      situacao: "problema",
      detalhe: `${tipo}: a empresa tem pendência neste órgão. Regularize antes de participar.`,
      validade: null,
    };
  }

  if (certidao.validade !== null && certidao.validade < referencia) {
    return {
      situacao: "vencido",
      detalhe: `${tipo} consultada pelo Shoyu, mas vale até ${dataBrasileira(certidao.validade)}, antes do prazo da proposta. Tire uma nova perto da data.`,
      validade: certidao.validade,
    };
  }

  return {
    situacao: "conferido",
    detalhe: `${tipo} consultada pelo Shoyu${certidao.validade ? `, válida até ${dataBrasileira(certidao.validade)}` : ""}.`,
    validade: certidao.validade,
  };
}

function agruparExigencias(exigencias) {
  const grupos = new Map();

  for (const exigencia of exigencias) {
    const documento = Object.hasOwn(DOCUMENTOS, exigencia.documento)
      ? exigencia.documento
      : "outro";
    const chave =
      documento === "outro"
        ? `outro:${String(exigencia.descricao).trim().toLowerCase()}`
        : documento;

    if (!grupos.has(chave)) {
      grupos.set(chave, {
        chave,
        documento,
        nome:
          documento === "outro"
            ? exigencia.descricao
            : DOCUMENTOS[documento].nome,
        categoria:
          documento === "outro"
            ? exigencia.categoria
            : DOCUMENTOS[documento].categoria,
        exigencias: [],
      });
    }

    grupos.get(chave).exigencias.push(exigencia);
  }

  return [...grupos.values()];
}

function posicao(lista, valor) {
  const indice = lista.indexOf(valor);

  return indice === -1 ? lista.length : indice;
}

// Monta o checklist de Prontidão da empresa para o edital.
// Devolve { itens, resumo }, comparando validades com `prazo ?? hoje` em
// Brasília.
function montarChecklist({
  exigencias,
  empresa,
  marcados = {},
  certidoes = {},
  prazo = null,
  hoje = new Date(),
}) {
  const referencia = dataEmBrasilia(prazo ?? hoje);

  const itens = agruparExigencias(exigencias)
    .map((grupo) => {
      const certidao = certidoes?.[grupo.documento] ?? null;
      let situacao;

      if (DOCUMENTOS[grupo.documento].conferido) {
        situacao = { ...situacaoDoCnpj(empresa), validade: null };
      } else if (certidao) {
        situacao = situacaoDaCertidao(certidao, referencia);
      } else {
        situacao = situacaoMarcada(grupo.chave, marcados, referencia);
      }

      return {
        ...grupo,
        ...situacao,
        pedeValidade: DOCUMENTOS[grupo.documento].temValidade,
        certidao,
      };
    })
    .sort(
      (a, b) =>
        posicao(ORDEM_DAS_CATEGORIAS, a.categoria) -
          posicao(ORDEM_DAS_CATEGORIAS, b.categoria) ||
        posicao(ORDEM_DOS_DOCUMENTOS, a.documento) -
          posicao(ORDEM_DOS_DOCUMENTOS, b.documento),
    );

  const contar = (condicao) => itens.filter(condicao).length;

  return {
    itens,
    resumo: {
      total: itens.length,
      faltam: contar((item) => PENDENTES.has(item.situacao)),
      preparar: contar((item) => item.situacao === "preparar"),
      prontos: contar(
        (item) => item.situacao === "tenho" || item.situacao === "conferido",
      ),
    },
  };
}

function verificarSancoes(sancoes) {
  if (sancoes?.situacao === "sem_sancoes") {
    return {
      situacao: "ok",
      texto:
        "Nenhuma sanção ativa no CEIS e no CNEP (Portal da Transparência).",
    };
  }

  if (sancoes?.situacao === "com_sancoes") {
    const lista = sancoes.sancoes
      .map((sancao) => `${sancao.tipo} (${sancao.orgao}, ${sancao.cadastro})`)
      .join("; ");

    return {
      situacao: "problema",
      texto: `A empresa tem sanção ativa: ${lista}. Confira se ela impede este edital.`,
    };
  }

  return {
    situacao: "nao_conferido",
    texto:
      "Não conferimos as sanções (CEIS e CNEP) agora. Consulte no Portal da Transparência.",
  };
}

function verificarRamo(empresa, edital) {
  const doEdital = edital.ramos ?? [];

  if (doEdital.length === 0) return null;

  const daEmpresa = new Set(
    (empresa.ramos ?? []).map((ramo) => ramo.id ?? ramo),
  );
  const emComum = doEdital.filter((ramo) => daEmpresa.has(ramo.id));

  if (emComum.length > 0) {
    return {
      situacao: "ok",
      texto: `O ramo da empresa combina com o edital (${emComum.map((r) => r.nome).join(", ")}).`,
    };
  }

  return {
    situacao: "alerta",
    texto: `O CNAE da empresa pode não cobrir o que este edital compra (${doEdital.map((r) => r.nome).join(", ")}). Confira se o objeto social inclui essa atividade.`,
  };
}

function verificarMeEpp(empresa, edital) {
  const itens = edital.itens ?? [];
  const exclusivos = itens.filter((item) => item.tipo_beneficio === 1).length;
  const comBeneficio = itens.filter((item) =>
    [1, 2, 3].includes(item.tipo_beneficio),
  ).length;

  if (comBeneficio === 0) return null;

  if (PORTES_ME_EPP.has(empresa.porte_id)) {
    return {
      situacao: "ok",
      texto:
        "A empresa é ME ou EPP na Receita: pode usar os itens exclusivos e a cota reservada. Lembre de declarar a condição na proposta.",
    };
  }

  if (exclusivos > 0 && exclusivos === itens.length) {
    return {
      situacao: "problema",
      texto:
        "Todos os itens são exclusivos para ME e EPP, e a empresa não é ME nem EPP na Receita.",
    };
  }

  if (exclusivos > 0) {
    return {
      situacao: "alerta",
      texto: `${exclusivos} de ${itens.length} itens são exclusivos para ME e EPP, e a empresa não é ME nem EPP na Receita: ela só pode disputar os outros.`,
    };
  }

  return null;
}

// Conferências automáticas pelo CNPJ: sanções (CEIS/CNEP), ramo e porte ME/EPP.
function verificar({ empresa, edital, sancoes }) {
  return [
    { id: "sancoes", ...verificarSancoes(sancoes) },
    { id: "ramo", ...verificarRamo(empresa, edital) },
    { id: "me_epp", ...verificarMeEpp(empresa, edital) },
  ].filter((verificacao) => verificacao.situacao);
}

exports.CATEGORIAS = CATEGORIAS;
exports.CERTIDOES_AUTOMATICAS = CERTIDOES_AUTOMATICAS;
exports.DIAS_DE_AVISO = DIAS_DE_AVISO;
exports.DOCUMENTOS = DOCUMENTOS;
exports.DOCUMENTOS_DA_EMPRESA = DOCUMENTOS_DA_EMPRESA;
exports.ErroMarcadosInvalidos = ErroMarcadosInvalidos;
exports.TAMANHO_MAXIMO_DO_PDF = TAMANHO_MAXIMO_DO_PDF;
exports.TEXTOS_DA_SITUACAO = TEXTOS_DA_SITUACAO;
exports.VERSAO_DAS_EXIGENCIAS = VERSAO_DAS_EXIGENCIAS;
exports.aplicarDocumentoEnviado = aplicarDocumentoEnviado;
exports.buscarDocumentoDaEmpresa = buscarDocumentoDaEmpresa;
exports.calcularSituacao = calcularSituacao;
exports.dataBrasileira = dataBrasileira;
exports.dataEmBrasilia = dataEmBrasilia;
exports.dataValida = dataValida;
exports.exigenciasParaLista = exigenciasParaLista;
exports.linkComoObter = linkComoObter;
exports.montarChecklist = montarChecklist;
exports.montarDocumentoDaEmpresa = montarDocumentoDaEmpresa;
exports.montarListaDaEmpresa = montarListaDaEmpresa;
exports.normalizarMarcados = normalizarMarcados;
exports.resumirSituacoes = resumirSituacoes;
exports.reverterMarcacao = reverterMarcacao;
exports.unirMarcados = unirMarcados;
exports.validarMarcados = validarMarcados;
exports.verificar = verificar;
