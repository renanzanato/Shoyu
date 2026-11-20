// A situação de um documento da empresa (tela /documentos). Nunca é salva:
// é sempre calculada na hora, senão uma certidão vencida continuaria
// "Válida". Função pura, roda também no navegador.
//
// As 4 regras:
// - nada enviado:                                  faltando
// - enviado sem validade (contrato, balanço...):   valida
// - a validade já passou:                          vencida
// - vence em DIAS_DE_AVISO dias ou menos:          vence_em_breve
// - senão:                                         valida
//
// Os dias são os de Brasília, e a certidão que vence hoje ainda vale hoje.

const DIAS_DE_AVISO = 15;

const TEXTOS = {
  valida: "Válida",
  vence_em_breve: "Vence em breve",
  vencida: "Vencida",
  faltando: "Faltando",
};

const DIA_EM_MS = 24 * 60 * 60 * 1000;

// A data (AAAA-MM-DD) em Brasília.
function dataEmBrasilia(momento) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date(momento));
}

// Dias de uma data AAAA-MM-DD para outra (contando no calendário, sem fuso).
function diasEntre(de, ate) {
  return Math.round((Date.parse(ate) - Date.parse(de)) / DIA_EM_MS);
}

// documento: { validade: "AAAA-MM-DD" | null } ou null (não enviado).
// hoje: o momento de agora (Date, texto ISO ou milissegundos).
function calcularSituacao(documento, hoje) {
  if (!documento) return "faltando";
  if (!documento.validade) return "valida";

  const faltam = diasEntre(dataEmBrasilia(hoje), documento.validade);

  if (faltam < 0) return "vencida";
  if (faltam <= DIAS_DE_AVISO) return "vence_em_breve";

  return "valida";
}

// { valida, vence_em_breve, vencida, faltando }: quantos em cada situação.
function resumir(situacoes) {
  const contagem = { valida: 0, vence_em_breve: 0, vencida: 0, faltando: 0 };

  for (const situacao of situacoes) contagem[situacao] += 1;

  return contagem;
}

function plural(quantidade, singular, plural) {
  return `${quantidade} ${quantidade === 1 ? singular : plural}`;
}

// "5 válidos, 1 vence em breve, 1 vencido, 2 faltando"
function textoDoResumo(contagem) {
  return [
    plural(contagem.valida, "válido", "válidos"),
    plural(contagem.vence_em_breve, "vence em breve", "vencem em breve"),
    plural(contagem.vencida, "vencido", "vencidos"),
    `${contagem.faltando} faltando`,
  ].join(", ");
}

exports.DIAS_DE_AVISO = DIAS_DE_AVISO;
exports.TEXTOS = TEXTOS;
exports.calcularSituacao = calcularSituacao;
exports.dataEmBrasilia = dataEmBrasilia;
exports.resumir = resumir;
exports.textoDoResumo = textoDoResumo;
