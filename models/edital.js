// Campos simples: saem do item do PNCP com o mesmo nome.
const CAMPOS_DIRETOS = [
  "numeroControlePNCP",
  "numeroCompra",
  "anoCompra",
  "sequencialCompra",
  "processo",
  "objetoCompra",
  "informacaoComplementar",
  "srp",
  "valorTotalEstimado",
  "valorTotalHomologado",
  "modalidadeId",
  "modalidadeNome",
  "modoDisputaId",
  "modoDisputaNome",
  "tipoInstrumentoConvocatorioCodigo",
  "tipoInstrumentoConvocatorioNome",
  "situacaoCompraId",
  "situacaoCompraNome",
  "dataAberturaProposta",
  "dataEncerramentoProposta",
  "dataPublicacaoPncp",
  "dataInclusao",
  "dataAtualizacao",
  "dataAtualizacaoGlobal",
  "linkSistemaOrigem",
  "linkProcessoEletronico",
  "justificativaPresencial",
  "emendaParlamentar",
  "usuarioNome",
];

// Objetos aninhados: cada um é achatado em campos com prefixo.
// { objetoNoPncp: { campoNoPncp: campoNoEdital } }
const CAMPOS_ANINHADOS = {
  orgaoEntidade: {
    cnpj: "orgaoCnpj",
    razaoSocial: "orgaoRazaoSocial",
    poderId: "orgaoPoderId",
    esferaId: "orgaoEsferaId",
  },
  unidadeOrgao: {
    codigoUnidade: "unidadeCodigo",
    nomeUnidade: "unidadeNome",
    ufSigla: "unidadeUfSigla",
    ufNome: "unidadeUfNome",
    municipioNome: "unidadeMunicipioNome",
    codigoIbge: "unidadeCodigoIbge",
  },
  orgaoSubRogado: {
    cnpj: "orgaoSubRogadoCnpj",
    razaoSocial: "orgaoSubRogadoRazaoSocial",
    poderId: "orgaoSubRogadoPoderId",
    esferaId: "orgaoSubRogadoEsferaId",
  },
  unidadeSubRogada: {
    codigoUnidade: "unidadeSubRogadaCodigo",
    nomeUnidade: "unidadeSubRogadaNome",
    ufSigla: "unidadeSubRogadaUfSigla",
    ufNome: "unidadeSubRogadaUfNome",
    municipioNome: "unidadeSubRogadaMunicipioNome",
    codigoIbge: "unidadeSubRogadaCodigoIbge",
  },
  amparoLegal: {
    codigo: "amparoLegalCodigo",
    nome: "amparoLegalNome",
    descricao: "amparoLegalDescricao",
  },
};

const CAMPOS_DE_VALOR = ["valorTotalEstimado", "valorTotalHomologado"];

// O PNCP manda 0 quando o valor é sigiloso ou não foi informado.
function limparValor(valor) {
  return valor === 0 ? null : valor;
}

const CAMPOS_DE_LINK = ["linkSistemaOrigem", "linkProcessoEletronico"];

function limparLink(link) {
  if (typeof link !== "string") return link;

  return link.trim() === "" ? null : link.trim();
}

const CAMPOS_DE_DATA = [
  "dataAberturaProposta",
  "dataEncerramentoProposta",
  "dataPublicacaoPncp",
  "dataInclusao",
  "dataAtualizacao",
  "dataAtualizacaoGlobal",
];

// Brasília não tem horário de verão desde 2019, antes de o PNCP existir.
const FUSO_DE_BRASILIA = "-03:00";

const DATA_SEM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;

// O PNCP manda as datas no horário de Brasília, mas sem o fuso
// ("2026-11-24T16:00:00"). Deixamos o fuso explícito para a data não ser
// lida como UTC nem como horário do servidor.
function colocarFusoDeBrasilia(data) {
  if (typeof data !== "string" || !DATA_SEM_FUSO.test(data)) return data;

  return data + FUSO_DE_BRASILIA;
}

// Converte um item cru do PNCP em um edital plano. Todo campo sempre existe
// no resultado: o que o PNCP não mandar vira null.
function converter(itemPncp) {
  const edital = {};

  for (const campo of CAMPOS_DIRETOS) {
    edital[campo] = itemPncp[campo] ?? null;
  }

  for (const [objeto, campos] of Object.entries(CAMPOS_ANINHADOS)) {
    const aninhado = itemPncp[objeto] ?? {};

    for (const [campoPncp, campoEdital] of Object.entries(campos)) {
      edital[campoEdital] = aninhado[campoPncp] ?? null;
    }
  }

  edital.fontesOrcamentarias = itemPncp.fontesOrcamentarias ?? [];

  for (const campo of CAMPOS_DE_VALOR) {
    edital[campo] = limparValor(edital[campo]);
  }

  for (const campo of CAMPOS_DE_LINK) {
    edital[campo] = limparLink(edital[campo]);
  }

  for (const campo of CAMPOS_DE_DATA) {
    edital[campo] = colocarFusoDeBrasilia(edital[campo]);
  }

  return edital;
}

const FORMATO_DO_DIA_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

function diaEmBrasilia(data) {
  return FORMATO_DO_DIA_EM_BRASILIA.format(data);
}

// Diz como está o prazo de envio de propostas do edital:
// - "sem_prazo": o PNCP não informou data de encerramento.
// - "encerrado": o prazo já passou.
// - "fecha_hoje": o prazo é hoje (dia de Brasília) e ainda não passou.
//   O instante exato do prazo ainda conta como "fecha_hoje".
// - "aberto": o prazo é de amanhã em diante.
function situacaoDoPrazo(edital, agora = new Date()) {
  if (!edital.dataEncerramentoProposta) return "sem_prazo";

  const prazo = new Date(edital.dataEncerramentoProposta);

  if (prazo < agora) return "encerrado";
  if (diaEmBrasilia(prazo) === diaEmBrasilia(agora)) return "fecha_hoje";

  return "aberto";
}

// Só o edital com prazo vencido deixa de estar aberto: edital sem prazo
// continua disponível.
function estaAberto(edital, agora = new Date()) {
  return situacaoDoPrazo(edital, agora) !== "encerrado";
}

exports.converter = converter;
exports.situacaoDoPrazo = situacaoDoPrazo;
exports.estaAberto = estaAberto;
