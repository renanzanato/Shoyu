// Formatação para as páginas. Só funções puras: este arquivo vai para o
// navegador, então não pode importar o banco.

// Pontuação do CNPJ: depois do 2º, 5º, 8º e 12º caractere.
const SEPARADORES = { 2: ".", 5: ".", 8: "/", 12: "-" };

// Põe a máscara 12.345.678/0001-90 enquanto a pessoa digita. Aceita letras
// (CNPJ alfanumérico), em maiúsculas, e corta no 14º caractere.
function mascararCnpj(digitado) {
  const caracteres = String(digitado ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 14);

  let mascarado = "";

  for (const [i, caractere] of [...caracteres].entries()) {
    mascarado += (SEPARADORES[i] ?? "") + caractere;
  }

  return mascarado;
}

const MOEDA = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function formatarValor(valor) {
  if (valor === null || valor === undefined) return "não informado";

  return MOEDA.format(valor);
}

const NUMERO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });

function formatarQuantidade(quantidade) {
  if (quantidade === null || quantidade === undefined) return "não informada";

  return NUMERO.format(quantidade);
}

// O fuso fixo faz o servidor e o navegador mostrarem o mesmo horário.
const DIA_EM_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const HORA_EM_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatarPrazo(data) {
  if (!data) return "sem prazo informado";

  const instante = new Date(data);

  return `${DIA_EM_BRASILIA.format(instante)} às ${HORA_EM_BRASILIA.format(instante)} (horário de Brasília)`;
}

function cidadeUf(cidade, uf) {
  const partes = [cidade, uf].filter(Boolean);

  return partes.length > 0 ? partes.join("/") : "local não informado";
}

// "2026-11-24" do dia em Brasília: o en-CA formata como ano-mês-dia.
const DIA_ISO_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

function diaEmBrasilia(instante) {
  return Date.parse(`${DIA_ISO_EM_BRASILIA.format(instante)}T00:00:00Z`);
}

// Quantos dias de calendário (de Brasília) faltam até o prazo: "fecha hoje",
// "falta 1 dia", "faltam 6 dias" ou "prazo encerrado". Sem prazo, null.
function faltamDias(prazo, agora = new Date()) {
  if (!prazo) return null;

  const instante = new Date(prazo);

  if (instante < agora) return "prazo encerrado";

  const dias = Math.round(
    (diaEmBrasilia(instante) - diaEmBrasilia(agora)) / (24 * 60 * 60 * 1000),
  );

  if (dias <= 0) return "fecha hoje";
  if (dias === 1) return "falta 1 dia";

  return `faltam ${dias} dias`;
}

const NOMES_DOS_CRITERIOS = {
  ramo: "Ramo",
  palavras: "Palavras-chave",
  localizacao: "Localização",
  prazo: "Prazo",
};

// ["Ramo 40/40", "Palavras-chave 20/30", ...] para mostrar a conta da nota.
function detalhamentoEmTexto(detalhamento, maximos) {
  return Object.entries(NOMES_DOS_CRITERIOS).map(
    ([criterio, nome]) =>
      `${nome} ${detalhamento[criterio] ?? 0}/${maximos[criterio]}`,
  );
}

function comPonto(frase) {
  return /[.!?]$/.test(frase) ? frase : `${frase}.`;
}

// O texto do resumo da IA para o card, ou null sem resumo.
function textoDoResumo(resumo) {
  if (!resumo?.o_que_compra) return null;

  const partes = [comPonto(resumo.o_que_compra)];

  if (resumo.quantidade_principal) {
    partes.push(
      comPonto(`Quantidade principal: ${resumo.quantidade_principal}`),
    );
  }

  return partes.join(" ");
}

// "+5511988887777" vira "(11) 98888-7777"; telefone de fora do Brasil fica
// como veio.
function formatarTelefone(telefone) {
  const brasileiro = String(telefone ?? "").match(
    /^\+55(\d{2})(\d{4,5})(\d{4})$/,
  );

  if (brasileiro) return `(${brasileiro[1]}) ${brasileiro[2]}-${brasileiro[3]}`;

  return telefone ?? "";
}

exports.formatarTelefone = formatarTelefone;
exports.faltamDias = faltamDias;
exports.detalhamentoEmTexto = detalhamentoEmTexto;
exports.textoDoResumo = textoDoResumo;
exports.mascararCnpj = mascararCnpj;
exports.formatarValor = formatarValor;
exports.formatarQuantidade = formatarQuantidade;
exports.formatarPrazo = formatarPrazo;
exports.cidadeUf = cidadeUf;
