// Formatação e datas no fuso de Brasília para as páginas e o painel.
// Só funções puras: este arquivo vai para o navegador, então não pode
// importar infra/.

import { dataEmBrasilia } from "models/prontidao.js";

const DIA_EM_MS = 24 * 60 * 60 * 1000;

const MOEDA = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const UM_DECIMAL = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 1,
});

const NUMERO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });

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

const DIA_E_MES_EM_BRASILIA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

// Os 14 caracteres do CNPJ, como a API recebe: letras e números nos 12
// primeiros (CNPJ alfanumérico), só números nos 2 dígitos verificadores.
export function cnpjSemPontuacao(valor) {
  let cnpj = "";

  for (const caractere of String(valor ?? "").toUpperCase()) {
    if (cnpj.length === 14) break;

    const aceita = cnpj.length < 12 ? /[A-Z0-9]/ : /\d/;
    if (aceita.test(caractere)) cnpj += caractere;
  }

  return cnpj;
}

// "12.ABC.345/01DE-35": pontua enquanto a pessoa digita, numérico ou
// alfanumérico.
export function formatarCnpj(valor) {
  const cnpj = cnpjSemPontuacao(valor);
  const partes = [
    cnpj.slice(0, 2),
    cnpj.slice(2, 5),
    cnpj.slice(5, 8),
    cnpj.slice(8, 12),
    cnpj.slice(12, 14),
  ];
  const separadores = ["", ".", ".", "/", "-"];

  return partes
    .map((parte, indice) => (parte ? separadores[indice] + parte : ""))
    .join("");
}

// O valor que a pessoa digitou, em reais: "1.234,56", "1.234", "1234.56" e
// "R$ 25" valem. Ponto seguido de grupos de 3 dígitos, sem vírgula, é
// milhar ("1.234" é mil duzentos e trinta e quatro). Vazio ou inválido, null.
export function lerValor(texto) {
  const limpo = String(texto ?? "").replace(/[^\d,.]/g, "");

  if (limpo === "") return null;

  let normalizado = limpo;

  if (limpo.includes(",")) {
    normalizado = limpo.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    normalizado = limpo.replace(/\./g, "");
  }

  if (!/^\d+(\.\d+)?$/.test(normalizado)) return null;

  return Number(normalizado);
}

export function formatarValor(valor) {
  if (valor === null || valor === undefined) return "não informado";

  return MOEDA.format(valor);
}

// "R$ 48 mil", "R$ 1,2 mi", "R$ 950": o valor curto do cartão.
export function valorCurto(valor) {
  if (valor === null || valor === undefined) return "valor não informado";

  const numero = Number(valor);

  if (numero >= 1_000_000) {
    return `R$ ${UM_DECIMAL.format(numero / 1_000_000)} mi`;
  }
  if (numero >= 1_000) return `R$ ${Math.round(numero / 1_000)} mil`;

  return `R$ ${Math.round(numero)}`;
}

export function formatarQuantidade(quantidade) {
  if (quantidade === null || quantidade === undefined) return "não informada";

  return NUMERO.format(quantidade);
}

export function formatarPrazo(data) {
  if (!data) return "sem prazo informado";

  const instante = new Date(data);

  return `${DIA_EM_BRASILIA.format(instante)} às ${HORA_EM_BRASILIA.format(instante)} (horário de Brasília)`;
}

export function prazoCurto(prazo) {
  return prazo ? DIA_E_MES_EM_BRASILIA.format(new Date(prazo)) : "sem prazo";
}

// "30/11 às 10:05", em Brasília: quando algo aconteceu, curto.
export function diaEHora(data) {
  const instante = new Date(data);

  return `${DIA_E_MES_EM_BRASILIA.format(instante)} às ${HORA_EM_BRASILIA.format(instante)}`;
}

// Dias de calendário (em Brasília) até o prazo; null sem prazo.
export function diasAte(prazo, agora = new Date()) {
  if (!prazo) return null;

  const dia = (instante) => Date.parse(`${dataEmBrasilia(instante)}T00:00:00Z`);

  return Math.round((dia(prazo) - dia(agora)) / DIA_EM_MS);
}

// "faltam 3 dias", "fecha hoje", "prazo encerrado". Null sem prazo.
export function textoDosDias(dias) {
  if (dias === null || dias === undefined) return null;
  if (dias < 0) return "prazo encerrado";
  if (dias === 0) return "fecha hoje";
  if (dias === 1) return "falta 1 dia";

  return `faltam ${dias} dias`;
}

export function cidadeUf(cidade, uf) {
  const partes = [cidade, uf].filter(Boolean);

  return partes.length > 0 ? partes.join("/") : "local não informado";
}
