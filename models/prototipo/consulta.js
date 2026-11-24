import { emailValido, somenteDigitos } from "models/campos.js";

const CHAVE_CONSULTAS = "shoyu_consultas";
const PESOS_DO_PRIMEIRO_DIGITO = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_DO_SEGUNDO_DIGITO = [6, ...PESOS_DO_PRIMEIRO_DIGITO];

// Dados de demonstração da consulta gratuita.
const EMPRESA = {
  nome: "Empresa Exemplo Comércio Ltda",
  atividade: "papelaria e material de escritório · Campinas/SP",
};

const EDITAIS = [
  {
    titulo: "Material de escritório",
    orgao: "Prefeitura de Exemplo (SP)",
    valor: "R$ 48 mil",
    prazo: "28/11",
    apta: true,
    chance: "alta",
  },
  {
    titulo: "Toner e cartuchos",
    orgao: "Câmara Municipal de Exemplo (SP)",
    valor: "R$ 12 mil",
    prazo: "25/11",
    apta: true,
    chance: "média",
  },
  {
    titulo: "Papel reciclado",
    orgao: "Universidade Federal (exemplo)",
    valor: "R$ 27 mil",
    prazo: "04/12",
    apta: true,
    chance: "alta",
  },
  {
    titulo: "Kits escolares",
    orgao: "Secretaria Estadual (exemplo)",
    valor: "R$ 310 mil",
    prazo: "09/12",
    apta: false,
    chance: "sem histórico",
  },
  {
    titulo: "Material de expediente",
    orgao: "Prefeitura de Outra Cidade (SP)",
    valor: "R$ 64 mil",
    prazo: "12/12",
    apta: true,
    chance: "média",
  },
  {
    titulo: "Mobiliário de escritório",
    orgao: "Tribunal Regional (exemplo)",
    valor: "R$ 520 mil",
    prazo: "15/12",
    apta: false,
    chance: "sem histórico",
  },
];

export const VAGAS_DE_FUNDADOR = { total: 300, ocupadas: 127 };

function digitoVerificador(cnpj, pesos) {
  const soma = pesos.reduce(
    (total, peso, indice) => total + Number(cnpj[indice]) * peso,
    0,
  );
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

function cnpjValido(cnpj) {
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;

  const primeiro = digitoVerificador(cnpj, PESOS_DO_PRIMEIRO_DIGITO);
  const segundo = digitoVerificador(cnpj, PESOS_DO_SEGUNDO_DIGITO);
  return cnpj[12] === String(primeiro) && cnpj[13] === String(segundo);
}

function lerConsultas() {
  try {
    const consultas = JSON.parse(window.localStorage.getItem(CHAVE_CONSULTAS));
    if (
      consultas &&
      typeof consultas === "object" &&
      !Array.isArray(consultas)
    ) {
      return consultas;
    }
  } catch {
    // A consulta de demonstração também funciona sem armazenamento local.
  }
  return {};
}

function registrarConsulta(consultas) {
  try {
    window.localStorage.setItem(CHAVE_CONSULTAS, JSON.stringify(consultas));
  } catch {
    // O armazenamento pode estar bloqueado no navegador.
  }
}

export function consultarCnpj(valor, hoje = new Date()) {
  const cnpj = somenteDigitos(valor);
  if (!cnpjValido(cnpj)) return { tipo: "invalido" };

  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1;
  const mesAtual = `${ano}-${String(mes).padStart(2, "0")}`;
  const consultas = lerConsultas();

  if (consultas[cnpj] === mesAtual) {
    const proximaConsulta = new Date(ano, mes, 1).toLocaleDateString("pt-BR");
    return { tipo: "limite", proximaConsulta };
  }

  registrarConsulta({ ...consultas, [cnpj]: mesAtual });
  return { tipo: "resultado", empresa: EMPRESA, editais: EDITAIS };
}

export function validarContato({ nome, telefone, email, consentimento }) {
  if (
    !nome.trim() ||
    somenteDigitos(telefone).length < 10 ||
    !emailValido(email)
  ) {
    return "Preencha nome, WhatsApp com DDD e um e-mail válido.";
  }
  if (!consentimento) return "Para receber, aceite a Política de privacidade.";
  return null;
}
