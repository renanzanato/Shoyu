// Registro canônico interno das plataformas de licitação (issue #30).
//
// Única fonte de identificador, nome, padrões de domínio, capacidade de
// Confirmação na origem, motivo explícito de Sem integração e instruções de
// participação. Consumido pela leitura da fase na origem
// (models/fase-na-origem.js), pelas instruções de como participar
// (models/participacao.js), pelo escopo de Elegibilidade
// (models/elegibilidade.js), pela fila de conferência
// (models/conferencia-na-origem.js) e pelos indicadores do monitoramento
// (models/monitoramento.js). Função pura (sem infra/).

const PLATAFORMAS = Object.freeze(
  [
    {
      id: "compras_gov",
      nome: "Compras.gov.br",
      dominios: [
        "comprasnet.gov.br",
        "compras.gov.br",
        "estaleiro.serpro.gov.br",
      ],
      integrada: false,
      motivoSemIntegracao:
        "Compras.gov.br: sem fonte oficial com a fase da sessão e página com hCaptcha",
      como: "Entre no Compras.gov.br com a conta gov.br (nível prata ou ouro) e faça o credenciamento no SICAF antes do prazo. É gratuito.",
    },
    {
      id: "portal_de_compras_publicas",
      nome: "Portal de Compras Públicas",
      dominios: ["portaldecompraspublicas.com.br"],
      integrada: true,
      motivoSemIntegracao: null,
      como: null,
    },
    {
      id: "bll",
      nome: "BLL Compras",
      dominios: ["bllcompras.com"],
      integrada: true,
      motivoSemIntegracao: null,
      como: null,
    },
    // Domínio institucional/alternativo da BLL sem leitor validado: preserva
    // o nome amigável em "Como participar" sem entrar na fila nem no
    // denominador de Cobertura de verificação.
    {
      id: "bll_org",
      nome: "BLL Compras",
      dominios: ["bll.org.br"],
      integrada: false,
      motivoSemIntegracao:
        "BLL Compras (bll.org.br): domínio sem leitor validado (sem integração)",
      como: null,
    },
    // A BNC usa o mesmo sistema da BLL no domínio bnccompras.com.
    {
      id: "bnc",
      nome: "BNC Compras",
      dominios: ["bnccompras.com"],
      integrada: true,
      motivoSemIntegracao: null,
      como: null,
    },
    {
      id: "bnc_org",
      nome: "BNC Compras",
      dominios: ["bnc.org.br"],
      integrada: false,
      motivoSemIntegracao:
        "BNC Compras (bnc.org.br): domínio sem leitor validado (sem integração)",
      como: null,
    },
    {
      id: "licitanet",
      nome: "Licitanet",
      dominios: ["licitanet.com.br"],
      integrada: false,
      motivoSemIntegracao: "Licitanet: sem integração",
      como: null,
    },
    {
      id: "licitar_digital",
      nome: "Licitar Digital",
      dominios: ["licitardigital.com.br"],
      integrada: false,
      motivoSemIntegracao:
        "Licitar Digital: página atrás do desafio do Cloudflare",
      como: null,
    },
    {
      id: "bb_licitacoes",
      nome: "Licitações-e (BB)",
      dominios: ["licitacoes-e.bb.com.br", "licitacoes-e2.bb.com.br"],
      integrada: false,
      motivoSemIntegracao: "Licitações-e (BB): sem integração",
      como: "Faça o cadastro de fornecedor no Licitações-e (BB) antes do prazo e envie a proposta por lá. Algumas plataformas cobram pelo uso: confira no site.",
    },
    {
      id: "banrisul",
      nome: "Pregão Banrisul",
      dominios: ["pregaobanrisul.com.br"],
      integrada: false,
      motivoSemIntegracao: "Pregão Banrisul: sem integração",
      como: null,
    },
    {
      id: "amm_licita",
      nome: "AMM Licita",
      dominios: ["ammlicita.org.br"],
      integrada: false,
      motivoSemIntegracao: "AMM Licita: sem integração",
      como: null,
    },
    {
      id: "licita_mais_brasil",
      nome: "Licita Mais Brasil",
      dominios: ["licitamaisbrasil.com.br"],
      integrada: false,
      motivoSemIntegracao: "Licita Mais Brasil: sem integração",
      como: null,
    },
    {
      id: "compras_br",
      nome: "ComprasBR",
      dominios: ["comprasbr.com.br"],
      integrada: false,
      motivoSemIntegracao: "ComprasBR: sem integração",
      como: null,
    },
  ].map((entrada) =>
    Object.freeze({
      ...entrada,
      dominios: Object.freeze([...entrada.dominios]),
    }),
  ),
);

const POR_ID = new Map(PLATAFORMAS.map((entrada) => [entrada.id, entrada]));

const CATEGORIAS_SEM_PLATAFORMA = Object.freeze({
  sem_link: Object.freeze({
    id: "sem_link",
    nome: "Sem link",
    motivoSemIntegracao: "O PNCP não informa o link da plataforma de origem",
  }),
  outros: Object.freeze({
    id: "outros",
    nome: "Portais diversos",
    motivoSemIntegracao: "Portais diversos sem integração",
  }),
});

function analisarLink(link) {
  if (typeof link !== "string" || link.trim() === "") return { vazio: true };

  try {
    const url = new URL(link.trim());

    if (!["http:", "https:"].includes(url.protocol)) return { invalido: true };

    return { host: url.hostname.toLowerCase() };
  } catch {
    return { invalido: true };
  }
}

function terminaEm(host, dominio) {
  return host === dominio || host.endsWith(`.${dominio}`);
}

function porId(id) {
  return POR_ID.get(id) ?? null;
}

// A plataforma canônica correspondente ao link http(s), ou null.
function identificar(link) {
  const { host } = analisarLink(link);

  if (!host) return null;

  return (
    PLATAFORMAS.find(({ dominios }) =>
      dominios.some((dominio) => terminaEm(host, dominio)),
    ) ?? null
  );
}

// A plataforma canônica correspondente ao link somente se tiver Confirmação
// na origem integrada; caso contrário, null.
function identificarIntegrada(link) {
  const encontrada = identificar(link);

  return encontrada?.integrada ? encontrada : null;
}

function ehIntegrada(id) {
  return porId(id)?.integrada === true;
}

function nome(id) {
  return porId(id)?.nome ?? CATEGORIAS_SEM_PLATAFORMA[id]?.nome ?? id;
}

function motivoSemIntegracao(id) {
  const entrada = porId(id);

  if (entrada) return entrada.integrada ? null : entrada.motivoSemIntegracao;

  return (
    CATEGORIAS_SEM_PLATAFORMA[id]?.motivoSemIntegracao ??
    CATEGORIAS_SEM_PLATAFORMA.outros.motivoSemIntegracao
  );
}

function instrucaoDeParticipacao(plataforma) {
  return (
    plataforma.como ??
    `Faça o cadastro de fornecedor na ${plataforma.nome} antes do prazo e envie a proposta por lá. Algumas plataformas cobram pelo uso: confira no site.`
  );
}

// Regex POSIX (~* no Postgres) ancorada ao host de uma URL http(s): aceita
// o domínio exato ou qualquer subdomínio, ignorando credenciais e porta.
function regexSqlDeDominios(dominios) {
  const escapados = dominios.map((dominio) => dominio.replaceAll(".", "\\."));

  return `^https?://([^/?#[:space:]]*@)?([a-z0-9_-]+\\.)*(${escapados.join("|")})(:[0-9]+)?([/?#]|$)`;
}

function condicaoSqlDeDominios(coluna, dominios) {
  return `btrim(coalesce(${coluna}, ''), E' \\t\\n\\r') ~* '${regexSqlDeDominios(dominios)}'`;
}

// Predicado SQL para filtrar apenas os domínios com leitor validado na fila
// de conferência na origem.
function condicaoSqlIntegrada(coluna) {
  const dominios = PLATAFORMAS.filter((entrada) => entrada.integrada).flatMap(
    (entrada) => entrada.dominios,
  );

  return condicaoSqlDeDominios(coluna, dominios);
}

// Expressão SQL CASE que classifica a coluna de link pelo mesmo registro
// canônico usado em JS ('sem_link', id da plataforma ou 'outros').
function expressaoSqlDaPlataforma(coluna) {
  const casos = PLATAFORMAS.map(
    ({ id, dominios }) =>
      `    WHEN ${condicaoSqlDeDominios(coluna, dominios)}\n      THEN '${id}'`,
  ).join("\n");

  return `
  CASE
    WHEN ${coluna} IS NULL OR btrim(${coluna}, E' \\t\\n\\r') = ''
      THEN 'sem_link'
${casos}
    ELSE 'outros'
  END
`;
}

exports.PLATAFORMAS = PLATAFORMAS;
exports.porId = porId;
exports.analisarLink = analisarLink;
exports.terminaEm = terminaEm;
exports.identificar = identificar;
exports.identificarIntegrada = identificarIntegrada;
exports.ehIntegrada = ehIntegrada;
exports.nome = nome;
exports.motivoSemIntegracao = motivoSemIntegracao;
exports.instrucaoDeParticipacao = instrucaoDeParticipacao;
exports.condicaoSqlIntegrada = condicaoSqlIntegrada;
exports.expressaoSqlDaPlataforma = expressaoSqlDaPlataforma;
