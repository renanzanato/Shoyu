// O checklist da empresa para um edital: os documentos que as exigências do
// edital pedem (models/exigencias.js), cada um com a situação dele para a
// empresa, e as conferências que o Shoyu faz sozinho pelo CNPJ (sanções,
// ramo e porte). Roda também no navegador: sem banco e sem rede. O que a
// empresa marca como "tenho" vem de fora (fica no navegador dela).
const { CATEGORIAS } = require("./categorias-de-exigencia.js");

// O catálogo, na ordem de exibição dentro de cada categoria. `validade`:
// documento com data de validade (a página pede a data). `preparar`: a
// empresa faz para cada edital (declaração, proposta), não guarda de um
// para outro. `conferido`: o Shoyu confere sozinho pelo CNPJ.
const DOCUMENTOS = {
  contrato_social: {
    nome: "Contrato social, estatuto ou CCMEI",
    categoria: "juridica",
  },
  documentos_dos_socios: {
    nome: "Documentos dos sócios, administradores e procuração",
    categoria: "juridica",
  },
  cnpj: { nome: "Inscrição no CNPJ", categoria: "fiscal", conferido: true },
  inscricao_estadual_municipal: {
    nome: "Inscrição estadual ou municipal",
    categoria: "fiscal",
  },
  certidao_federal: {
    nome: "Certidão federal (Receita Federal e PGFN)",
    categoria: "fiscal",
    validade: true,
  },
  certidao_estadual: {
    nome: "Certidão de tributos estaduais",
    categoria: "fiscal",
    validade: true,
  },
  certidao_municipal: {
    nome: "Certidão de tributos municipais",
    categoria: "fiscal",
    validade: true,
  },
  certidao_fgts: {
    nome: "Certificado de regularidade do FGTS (CRF)",
    categoria: "fiscal",
    validade: true,
  },
  certidao_trabalhista: {
    nome: "Certidão negativa de débitos trabalhistas (CNDT)",
    categoria: "fiscal",
    validade: true,
  },
  certidao_falencia: {
    nome: "Certidão negativa de falência e recuperação judicial",
    categoria: "economica",
    validade: true,
  },
  balanco: {
    nome: "Balanço patrimonial e índices financeiros",
    categoria: "economica",
  },
  atestado_capacidade: {
    nome: "Atestados de capacidade técnica",
    categoria: "tecnica",
  },
  registro_conselho: {
    nome: "Registro em conselho profissional (CREA, CRA, CRF...)",
    categoria: "tecnica",
    validade: true,
  },
  alvaras: {
    nome: "Alvarás e licenças (funcionamento, sanitário, ambiental)",
    categoria: "tecnica",
    validade: true,
  },
  equipe_tecnica: {
    nome: "Equipe técnica e comprovação de vínculo",
    categoria: "tecnica",
  },
  visita_tecnica: {
    nome: "Visita técnica ou declaração de conhecimento do local",
    categoria: "tecnica",
    preparar: true,
  },
  declaracoes: {
    nome: "Declarações assinadas pela empresa",
    categoria: "proposta",
    preparar: true,
  },
  proposta: {
    nome: "Proposta de preço e os dados dela",
    categoria: "proposta",
    preparar: true,
  },
  amostra: { nome: "Amostra ou catálogo do produto", categoria: "proposta" },
  garantia: { nome: "Garantia da proposta", categoria: "proposta" },
  outro: { nome: "Outros documentos", categoria: "proposta" },
};

// Situações que contam como "falta" no resumo.
const PENDENTES = new Set(["falta", "vencido", "problema"]);

const PORTES_ME_EPP = new Set([1, 3]);

const FORMATO_DE_DATA = /^\d{4}-\d{2}-\d{2}$/;

// A data (AAAA-MM-DD) em Brasília, que é o fuso dos prazos dos editais.
function dataEmBrasilia(momento) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date(momento));
}

function dataBrasileira(data) {
  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

// A marcação da empresa para o documento, ou null se não houver ou estiver
// fora do formato (vem do navegador, que a pessoa pode ter mexido).
function marcacao(marcados, documento) {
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
  const marcado = marcacao(marcados, documento);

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

const TIPOS_DE_CERTIDAO = {
  negativa: "Certidão negativa",
  positiva_com_efeito_de_negativa:
    "Certidão positiva com efeito de negativa (vale para licitar)",
  positiva: "Certidão positiva",
};

// A situação de uma certidão consultada pelo Shoyu (models/certidoes.js).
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

// Agrupa as exigências pelo documento. "outro" só agrupa as de mesma
// descrição: cada exigência fora do catálogo vira um item com ela.
function agrupar(exigencias) {
  const grupos = new Map();

  for (const exigencia of exigencias) {
    const documento = Object.hasOwn(DOCUMENTOS, exigencia.documento)
      ? exigencia.documento
      : "outro";
    // A chave é o que a marcação da empresa guarda, e vale para todos os
    // editais: por isso a descrição, não a posição na lista.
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

const ORDEM_DAS_CATEGORIAS = Object.keys(CATEGORIAS);
const ORDEM_DOS_DOCUMENTOS = Object.keys(DOCUMENTOS);

function posicao(lista, valor) {
  const indice = lista.indexOf(valor);

  return indice === -1 ? lista.length : indice;
}

// Monta o checklist da empresa para o edital. Recebe:
// - exigencias: as lidas do edital, cada uma com `documento`;
// - empresa: a linha da tabela empresas (pode_licitar, situacao_cadastral_nome);
// - marcados: { [documento]: { tem, validade } }, o que a empresa marcou;
// - certidoes: { [documento]: certidão } consultadas pelo Shoyu
//   (models/certidoes.js); valem mais que a marcação;
// - prazo: o fim do prazo da proposta; as certidões precisam valer até ele
//   (sem prazo, até hoje).
// Devolve { itens, resumo }. Cada item: { chave, documento, nome, categoria,
// exigencias, situacao, detalhe, validade, pedeValidade, certidao }, com
// certidao a consultada pelo Shoyu (ou null) e situacao
// "conferido", "problema", "tenho", "vencido", "falta" ou "preparar".
function montarChecklist({
  exigencias,
  empresa,
  marcados = {},
  certidoes = {},
  prazo = null,
  hoje = new Date(),
}) {
  const referencia = dataEmBrasilia(prazo ?? hoje);

  const itens = agrupar(exigencias)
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
        pedeValidade: Boolean(DOCUMENTOS[grupo.documento].validade),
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

// O que o Shoyu confere sozinho: sanções, ramo (CNAE) e porte (ME/EPP).
// Devolve [{ id, situacao, texto }], com situacao "ok", "alerta",
// "problema" ou "nao_conferido". Ramo e porte só aparecem quando o edital
// dá como conferir.
function verificar({ empresa, edital, sancoes }) {
  return [
    { id: "sancoes", ...verificarSancoes(sancoes) },
    { id: "ramo", ...verificarRamo(empresa, edital) },
    { id: "me_epp", ...verificarMeEpp(empresa, edital) },
  ].filter((verificacao) => verificacao.situacao);
}

exports.DOCUMENTOS = DOCUMENTOS;
exports.montarChecklist = montarChecklist;
exports.verificar = verificar;
