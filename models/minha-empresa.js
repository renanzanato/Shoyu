// A empresa de quem entrou, vista do navegador (GET/PUT
// /api/v1/minha-empresa). Buscar por CNPJ é livre; acompanhar a empresa e
// guardar as marcações do checklist no Shoyu exige login. Quem não entrou
// continua com as marcações só no navegador (models/marcacoes.js).
//
// O fetch vem de fora para os testes poderem simular a API.

const marcacoes = require("./marcacoes.js");
const { normalizarMarcados } = require("./prontidao.js");

const URL_DA_EMPRESA = "/api/v1/minha-empresa";
const URL_DOS_MARCADOS = "/api/v1/minha-empresa/marcados";

const ANONIMO = { logado: false, empresa: null, aviso: null, marcados: {} };

async function chamar(fetch, url, opcoes) {
  const resposta = await fetch(url, opcoes);
  const corpo = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const erro = new Error(
      corpo?.erro ?? `A API respondeu ${resposta.status}.`,
    );
    erro.status = resposta.status;
    throw erro;
  }

  return corpo;
}

function enviar(fetch, url, corpo) {
  return chamar(fetch, url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

function comoEstado({ empresa, aviso, marcados }) {
  return {
    logado: true,
    empresa: empresa ?? null,
    aviso: aviso ?? null,
    marcados: marcados ?? {},
  };
}

// { logado, empresa, aviso, marcados }. Não lança: sem sessão ou com a rede
// fora, é como quem não entrou.
async function carregar({ fetch }) {
  try {
    return comoEstado(await chamar(fetch, URL_DA_EMPRESA));
  } catch {
    return { ...ANONIMO };
  }
}

async function guardarMarcados(marcados, { fetch }) {
  const corpo = await enviar(fetch, URL_DOS_MARCADOS, { marcados });

  return corpo.marcados;
}

// Passa a acompanhar a empresa do CNPJ. As marcações válidas que a pessoa
// fez no navegador antes de entrar vão junto, se o servidor ainda não tem
// nenhuma.
async function acompanhar(cnpj, { fetch, marcadosDoNavegador = {} }) {
  const estado = comoEstado(await enviar(fetch, URL_DA_EMPRESA, { cnpj }));
  const validos = normalizarMarcados(marcadosDoNavegador);

  const servidorVazio = Object.keys(estado.marcados).length === 0;
  const temNoNavegador = Object.keys(validos).length > 0;

  if (servidorVazio && temNoNavegador) {
    estado.marcados = await guardarMarcados(validos, { fetch });
  }

  return estado;
}

// O que esse CNPJ é para quem está na página: "conferindo" (ainda
// perguntando ao servidor), "anonimo" (não entrou), "minha" (a empresa que
// ele acompanha) ou "outra".
function situacao(estado, cnpj) {
  if (estado === undefined) return "conferindo";
  if (!estado.logado) return "anonimo";

  return estado.empresa?.cnpj === cnpj ? "minha" : "outra";
}

// As marcações desse CNPJ: as guardadas no Shoyu, se é a empresa que a
// pessoa acompanha; senão, as do navegador.
function lerMarcados(estado, cnpj) {
  return situacao(estado, cnpj) === "minha"
    ? estado.marcados
    : marcacoes.ler(cnpj);
}

// Guarda onde lerMarcados vai procurar. Lança se o Shoyu não aceitar.
async function guardarOndeMora(estado, cnpj, marcados, { fetch }) {
  if (situacao(estado, cnpj) === "minha") {
    return guardarMarcados(marcados, { fetch });
  }

  marcacoes.guardar(cnpj, marcados);

  return marcados;
}

exports.carregar = carregar;
exports.lerMarcados = lerMarcados;
exports.guardarOndeMora = guardarOndeMora;
exports.acompanhar = acompanhar;
exports.guardarMarcados = guardarMarcados;
exports.situacao = situacao;
