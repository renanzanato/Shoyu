// "Como participar" de um edital: onde enviar a proposta, o que a modalidade
// e o modo de disputa querem dizer, os benefícios para ME/EPP e o registro
// de preços. Tudo sai dos dados do PNCP já guardados no banco, por regra fixa:
// sem IA e sem baixar o edital, então nada aqui é inventado.

// O que cada modalidade do PNCP quer dizer, pelo id dela.
const MODALIDADES = {
  1: "Leilão: o órgão vende bens. Quem participa compra, dando lances.",
  2: "Diálogo competitivo: o órgão conversa com empresas selecionadas para chegar à solução e depois elas mandam propostas.",
  3: "Concurso: escolhe um trabalho técnico, científico ou artístico, e quem vence ganha um prêmio.",
  4: "Concorrência: licitação para obras, serviços de engenharia e compras ou serviços especiais. O vencedor pode sair por menor preço, técnica e preço ou outro critério: veja no edital.",
  5: "Concorrência: licitação para obras, serviços de engenharia e compras ou serviços especiais. O vencedor pode sair por menor preço, técnica e preço ou outro critério: veja no edital.",
  6: "Pregão: licitação para bens e serviços comuns. As empresas mandam a proposta e, na sessão, dão lances. Ganha o menor preço (ou o maior desconto), se os documentos estiverem em ordem.",
  7: "Pregão: licitação para bens e serviços comuns. As empresas mandam a proposta e, na sessão, dão lances. Ganha o menor preço (ou o maior desconto), se os documentos estiverem em ordem.",
  8: "Dispensa: compra direta, sem licitação, de valor baixo ou em caso previsto em lei. Mesmo assim o órgão costuma pedir propostas de mais de uma empresa.",
  9: "Inexigibilidade: contratação direta, sem disputa, quando só um fornecedor pode atender.",
  10: "Manifestação de interesse: o órgão pede estudos ou projetos a empresas; ainda não é uma compra.",
  11: "Pré-qualificação: o órgão seleciona antes empresas ou produtos que poderão entrar em licitações futuras.",
  12: "Credenciamento: não tem disputa de preço. Toda empresa que cumpre as exigências é cadastrada e pode ser chamada, em geral pelo preço que o órgão definiu. Envie os documentos enquanto o credenciamento estiver aberto.",
  13: "Leilão: o órgão vende bens. Quem participa compra, dando lances.",
  14: "Inaplicabilidade da licitação: o órgão informa que esta contratação não segue a lei de licitações.",
  15: "Chamada pública: usada sobretudo para comprar da agricultura familiar (como na alimentação escolar). Quem participa envia um projeto de venda com os documentos pedidos.",
};

// Modalidades em que não dá para simplesmente vender ao órgão.
const AVISOS = {
  1: "Neste edital o órgão vende, não compra: não é uma oportunidade de venda.",
  13: "Neste edital o órgão vende, não compra: não é uma oportunidade de venda.",
  9: "Contratação direta: o órgão já escolheu o fornecedor. Normalmente não há como entrar.",
  10: "Ainda não é uma compra: o órgão só quer estudos ou projetos.",
};

const PRESENCIAIS = new Set([5, 7, 13]);

// O que cada modo de disputa quer dizer. O 5 ("Não se aplica") fica de fora.
const DISPUTAS = {
  1: "Aberto: na sessão, as empresas dão lances públicos, um depois do outro, e cada uma pode baixar o próprio preço.",
  2: "Fechado: cada empresa manda uma proposta só, em sigilo até a abertura, sem lances.",
  3: "Aberto-fechado: começa com lances públicos e, no fim, as mais bem colocadas dão um lance final fechado.",
  4: "Dispensa com disputa: as empresas dão lances pelo sistema durante um período curto, marcado no aviso.",
  6: "Fechado-aberto: primeiro todas mandam proposta fechada; as melhores passam para a etapa de lances públicos.",
};

// Plataformas onde a proposta é enviada, pelo fim do endereço do link.
const PLATAFORMAS = [
  {
    nome: "Compras.gov.br",
    dominios: [
      "comprasnet.gov.br",
      "compras.gov.br",
      "estaleiro.serpro.gov.br",
    ],
    como: "Entre no Compras.gov.br com a conta gov.br (nível prata ou ouro) e faça o credenciamento no SICAF antes do prazo. É gratuito.",
  },
  { nome: "BLL Compras", dominios: ["bllcompras.com", "bll.org.br"] },
  {
    nome: "BNC - Bolsa Nacional de Compras",
    dominios: ["bnccompras.com", "bnc.org.br"],
  },
  { nome: "Licitanet", dominios: ["licitanet.com.br"] },
  {
    nome: "Portal de Compras Públicas",
    dominios: ["portaldecompraspublicas.com.br"],
  },
  { nome: "Licitar Digital", dominios: ["licitardigital.com.br"] },
  { nome: "AMM Licita", dominios: ["ammlicita.org.br"] },
  { nome: "Licita Mais Brasil", dominios: ["licitamaisbrasil.com.br"] },
  { nome: "ComprasBR", dominios: ["comprasbr.com.br"] },
  { nome: "Pregão Banrisul", dominios: ["pregaobanrisul.com.br"] },
];

// O PNCP só publica: a proposta nunca é enviada por ele.
const DOMINIOS_QUE_NAO_RECEBEM_PROPOSTA = ["pncp.gov.br"];

const COMO_SEM_LINK =
  "O PNCP não informa onde enviar a proposta. Veja no edital (em Documentos) onde e como enviar.";

const COMO_PRESENCIAL =
  "A proposta é entregue no órgão, na sessão marcada. O endereço e o horário estão no edital (em Documentos).";

// Endereço com cara de site, mesmo sem o "https://" na frente.
const PARECE_ENDERECO = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i;

// O link do sistema de origem, se for mesmo um endereço; null se não for.
// O PNCP aceita qualquer texto nesse campo ("CONFORME EDITAL", número do
// processo...). Endereço sem "https://" ganha o https://.
function linkValido(texto) {
  if (typeof texto !== "string") return null;

  const limpo = texto.trim();
  const comEsquema = /^https?:\/\//i.test(limpo)
    ? limpo
    : PARECE_ENDERECO.test(limpo)
      ? `https://${limpo}`
      : null;

  if (comEsquema === null) return null;

  try {
    const url = new URL(comEsquema);
    return url.hostname.includes(".") ? comEsquema : null;
  } catch {
    return null;
  }
}

function terminaEm(host, dominio) {
  return host === dominio || host.endsWith(`.${dominio}`);
}

function plataforma(edital) {
  const link = linkValido(edital.link_sistema_origem);
  const presencial = PRESENCIAIS.has(edital.modalidade_id);
  const host = link === null ? null : new URL(link).hostname.toLowerCase();

  if (
    host === null ||
    DOMINIOS_QUE_NAO_RECEBEM_PROPOSTA.some((d) => terminaEm(host, d))
  ) {
    return {
      nome: null,
      link: null,
      como: presencial ? COMO_PRESENCIAL : COMO_SEM_LINK,
    };
  }

  const conhecida = PLATAFORMAS.find((p) =>
    p.dominios.some((d) => terminaEm(host, d)),
  );

  if (conhecida) {
    return {
      nome: conhecida.nome,
      link,
      como:
        conhecida.como ??
        `Faça o cadastro de fornecedor na ${conhecida.nome} antes do prazo e envie a proposta por lá. Algumas plataformas cobram pelo uso: confira no site.`,
    };
  }

  return {
    nome: null,
    link,
    como: presencial
      ? COMO_PRESENCIAL
      : "A proposta vai pelo site indicado pelo órgão. Veja nele, ou no edital, como se cadastrar e enviar.",
  };
}

function plural(quantidade, singular, varios) {
  return quantidade === 1 ? singular : varios;
}

// As frases sobre ME/EPP, pelo tipo de benefício dos itens:
// 1 = exclusivo, 2 = subcontratação, 3 = cota reservada.
function meEpp(itens) {
  const contar = (tipo) =>
    itens.filter((item) => item.tipo_beneficio === tipo).length;
  const exclusivos = contar(1);
  const subcontratacao = contar(2);
  const cota = contar(3);
  const frases = [];

  if (exclusivos > 0 && exclusivos === itens.length) {
    frases.push(
      "Todos os itens são exclusivos para ME e EPP (o MEI conta como ME).",
    );
  } else if (exclusivos > 0) {
    frases.push(
      `${exclusivos} de ${itens.length} itens ${plural(exclusivos, "é exclusivo", "são exclusivos")} para ME e EPP (o MEI conta como ME).`,
    );
  }

  if (cota > 0) {
    frases.push(
      `${cota} ${plural(cota, "item tem", "itens têm")} cota reservada para ME e EPP.`,
    );
  }

  if (subcontratacao > 0) {
    frases.push(
      `Em ${subcontratacao} ${plural(subcontratacao, "item", "itens")}, quem vencer precisa subcontratar ME ou EPP.`,
    );
  }

  return frases;
}

// Recebe o edital como o edital.buscarPorId devolve (com os itens).
function comoParticipar(edital) {
  const disputa = DISPUTAS[edital.modo_disputa_id];

  return {
    plataforma: plataforma(edital),
    modalidade: {
      nome: edital.modalidade_nome ?? null,
      explicacao: MODALIDADES[edital.modalidade_id] ?? null,
    },
    aviso: AVISOS[edital.modalidade_id] ?? null,
    disputa: disputa
      ? { nome: edital.modo_disputa_nome ?? null, explicacao: disputa }
      : null,
    me_epp: meEpp(edital.itens ?? []),
    registro_de_precos: edital.srp
      ? "É registro de preços: o órgão registra o preço de quem vencer e compra aos poucos, enquanto a ata vale (em geral, 1 ano). Ele não é obrigado a comprar toda a quantidade."
      : null,
    presencial: edital.justificativa_presencial?.trim() || null,
  };
}

exports.linkValido = linkValido;
exports.comoParticipar = comoParticipar;
