const editaisDeExemplo = [
  {
    id: 1,
    local: "Exemplo/SP",
    titulo: "Material de escritório",
    orgao: "Prefeitura de Exemplo (SP)",
    modalidade: "Pregão eletrônico",
    valor: "R$ 48 mil",
    prazo: "28/11",
    dias: 5,
    apta: true,
    chance: "Alta",
    historico: true,
    novo: true,
    objeto:
      "Papel A4, canetas, grampeadores e pastas para 30 escolas municipais.",
    documentosFaltantes: [],
  },
  {
    id: 2,
    local: "Exemplo/SP",
    titulo: "Toner e cartuchos",
    orgao: "Câmara Municipal de Exemplo (SP)",
    modalidade: "Dispensa eletrônica",
    valor: "R$ 12 mil",
    prazo: "25/11",
    dias: 2,
    apta: true,
    chance: "Média",
    historico: true,
    novo: true,
    objeto: "Toners compatíveis para 40 impressoras da Câmara.",
    documentosFaltantes: [],
  },
  {
    id: 3,
    local: "SP (estadual)",
    titulo: "Kits escolares",
    orgao: "Secretaria Estadual de Educação (exemplo)",
    modalidade: "Pregão eletrônico",
    valor: "R$ 310 mil",
    prazo: "09/12",
    dias: 16,
    apta: false,
    chance: "Sem histórico",
    historico: false,
    novo: true,
    objeto: "Kits com caderno, lápis, borracha e régua para 6 mil alunos.",
    documentosFaltantes: [
      "Atestado de capacidade técnica de fornecimento semelhante",
    ],
  },
  {
    id: 4,
    local: "Federal",
    titulo: "Papel reciclado",
    orgao: "Universidade Federal (exemplo)",
    modalidade: "Pregão eletrônico",
    valor: "R$ 27 mil",
    prazo: "04/12",
    dias: 11,
    apta: true,
    chance: "Alta",
    historico: true,
    novo: false,
    objeto: "Resmas de papel reciclado para os campi.",
    documentosFaltantes: [],
  },
  {
    id: 5,
    local: "Outra Cidade/SP",
    titulo: "Material de expediente",
    orgao: "Prefeitura de Outra Cidade (SP)",
    modalidade: "Pregão eletrônico",
    valor: "R$ 64 mil",
    prazo: "12/12",
    dias: 19,
    apta: true,
    chance: "Média",
    historico: true,
    novo: false,
    objeto: "Itens variados de expediente para as secretarias.",
    documentosFaltantes: [],
  },
  {
    id: 6,
    local: "Federal",
    titulo: "Mobiliário de escritório",
    orgao: "Tribunal Regional (exemplo)",
    modalidade: "Concorrência",
    valor: "R$ 520 mil",
    prazo: "15/12",
    dias: 22,
    apta: false,
    chance: "Sem histórico",
    historico: false,
    novo: false,
    objeto: "Mesas, cadeiras e armários para 3 andares.",
    documentosFaltantes: [
      "CNAE de móveis não consta no seu cadastro",
      "Balanço patrimonial do último exercício",
    ],
  },
];

const funilDeExemplo = {
  Analisando: [
    {
      id: "exemplo-0-0",
      titulo: "Papel A4 · Prefeitura (exemplo)",
      resumo: "R$ 22 mil · até 30/11",
    },
  ],
  Documentos: [
    {
      id: "exemplo-1-0",
      titulo: "Envelopes · Autarquia (exemplo)",
      resumo: "R$ 8 mil · até 02/12",
    },
  ],
  "Proposta enviada": [],
  Resultado: [],
};

export const documentos = [
  {
    nome: "CND Federal (Receita/PGFN)",
    validade: "02/12/2026",
    situacao: "w",
    rotulo: "vence em 13 dias",
  },
  {
    nome: "CRF do FGTS",
    validade: "20/12/2026",
    situacao: "ok",
    rotulo: "em dia",
  },
  {
    nome: "CND Trabalhista (CNDT)",
    validade: "15/01/2027",
    situacao: "ok",
    rotulo: "em dia",
  },
  {
    nome: "Certidão Estadual (SP)",
    validade: "10/11/2026",
    situacao: "no",
    rotulo: "vencida",
  },
  {
    nome: "Certidão Municipal",
    validade: "28/02/2027",
    situacao: "ok",
    rotulo: "em dia",
  },
  {
    nome: "Contrato social",
    validade: "—",
    situacao: "ok",
    rotulo: "em dia",
  },
];

export const etapas = Object.keys(funilDeExemplo);

export const filtros = {
  todos: { titulo: "Todos", aceita: () => true },
  apta: { titulo: "Estou apta", aceita: (edital) => edital.apta },
  prazo: { titulo: "Prazo curto", aceita: (edital) => edital.dias <= 7 },
  hist: { titulo: "Com histórico", aceita: (edital) => edital.historico },
};

export const requisitos = [
  { nome: "Cartão CNPJ ativo", valido: true },
  { nome: "CND Federal", valido: true },
  { nome: "Certidão Estadual (SP)", valido: false },
  { nome: "CRF do FGTS", valido: true },
];

export const avisos = [
  {
    titulo: "Alertas diários no WhatsApp",
    descricao: "editais novos, todo dia às 8h",
    ativo: true,
  },
  {
    titulo: "Aviso de certidão vencendo",
    descricao: "15 dias antes",
    ativo: true,
  },
  {
    titulo: "Resumo semanal por e-mail",
    descricao: "segunda-feira",
    ativo: false,
  },
];

export function painelDeExemplo() {
  return { editais: editaisDeExemplo, funil: funilDeExemplo };
}

export function avaliarEdital(painel, edital, participar) {
  if (!painel.editais.some(({ id }) => id === edital.id)) return painel;

  const editais = painel.editais.filter(({ id }) => id !== edital.id);
  if (!participar) return { ...painel, editais };

  const entrada = {
    id: edital.id,
    titulo: `${edital.titulo} · ${edital.orgao.split(" (")[0]}`,
    resumo: `${edital.valor} · até ${edital.prazo}`,
  };
  return {
    editais,
    funil: {
      ...painel.funil,
      Analisando: [...painel.funil.Analisando, entrada],
    },
  };
}

export function avancarNoFunil(painel, etapa, destino, item) {
  if (!painel.funil[etapa].some(({ id }) => id === item.id)) return painel;

  return {
    ...painel,
    funil: {
      ...painel.funil,
      [etapa]: painel.funil[etapa].filter(({ id }) => id !== item.id),
      [destino]: [...painel.funil[destino], item],
    },
  };
}

export function temaDaResposta(texto) {
  const pergunta = texto.toLowerCase();
  if (pergunta.includes("certid")) return "certidoes";
  if (pergunta.includes("apta")) return "aptidao";
  return "editais";
}
