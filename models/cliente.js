// Cliente único do navegador para comunicação HTTP com as rotas do Shoyu e
// armazenamento local das marcações de checklist. Roda no navegador (nunca
// importa infra/) e recebe os adaptadores de rede (`fetch`) e armazenamento
// local (`storage`) para testes determinísticos.

import { cnpjSemPontuacao } from "models/apresentacao.js";
import { formatarPreviaDaHome } from "models/painel.js";
import { normalizarMarcados } from "models/prontidao.js";

export const TAMANHO_DA_PREVIA = 3;

const POR_PAGINA = 30;
const RESUMOS_POR_PEDIDO = 20;
const URL_DA_EMPRESA = "/api/v1/minha-empresa";
const URL_DOS_MARCADOS = "/api/v1/minha-empresa/marcados";
const ANONIMO = { logado: false, empresa: null, aviso: null, marcados: {} };

const MENSAGENS_DA_PREVIA = {
  cnpjIncompleto: "CNPJ inválido. Confira os 14 caracteres.",
  naoEncontrada: "Não achamos esse CNPJ na Receita Federal.",
  semEditais:
    "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
  erro: "A consulta está com problema agora. Tente de novo em alguns minutos.",
};

export class ErroDaApi extends Error {
  constructor(status, corpo) {
    super(corpo?.erro ?? `A API respondeu ${status}.`);
    this.status = status;
    // A explicação devolvida pela API para a pessoa, quando existe.
    this.explicacao = corpo?.erro ?? null;
  }
}

// `corpo` vai como JSON; `pdf` (File ou Blob), cru.
async function chamar(
  url,
  { fetch = globalThis.fetch, metodo = "GET", corpo, pdf } = {},
) {
  const resposta = await fetch(url, {
    method: metodo,
    ...(pdf !== undefined
      ? { headers: { "Content-Type": "application/pdf" }, body: pdf }
      : corpo === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(corpo),
          }),
  });
  const json = await resposta.json().catch(() => null);

  if (!resposta.ok) throw new ErroDaApi(resposta.status, json);

  return json;
}

function chaveDasMarcacoes(cnpj) {
  return `shoyu:documentos:${cnpj}`;
}

function lerDoArmazenamento(cnpj, storage) {
  try {
    const alvo = storage === undefined ? globalThis.localStorage : storage;
    const salvo = JSON.parse(alvo.getItem(chaveDasMarcacoes(cnpj)));

    return salvo && typeof salvo === "object" && !Array.isArray(salvo)
      ? salvo
      : {};
  } catch {
    return {};
  }
}

function gravarNoArmazenamento(cnpj, marcados, storage) {
  try {
    const alvo = storage === undefined ? globalThis.localStorage : storage;
    alvo.setItem(chaveDasMarcacoes(cnpj), JSON.stringify(marcados));
  } catch {
    // Sem armazenamento: a marcação vale até fechar a página.
  }
}

function comoEstado({ empresa, aviso, marcados }) {
  return {
    logado: true,
    empresa: empresa ?? null,
    aviso: aviso ?? null,
    marcados: marcados ?? {},
  };
}

// Acha a empresa na Receita (e cadastra no Shoyu): { empresa, aviso }.
export function buscarEmpresa(cnpj, opcoes = {}) {
  return chamar("/api/v1/empresas", {
    ...opcoes,
    metodo: "POST",
    corpo: { cnpj },
  });
}

// Uma página de Oportunidades da empresa, como a API devolve.
export function buscarEditais(
  cnpj,
  pagina,
  { fetch, porPagina = POR_PAGINA } = {},
) {
  return chamar(
    `/api/v1/empresas/${encodeURIComponent(cnpj)}/oportunidades?por_pagina=${porPagina}&pagina=${pagina}`,
    { fetch },
  );
}

// A consulta da Home pública (/): cadastra a empresa pelo CNPJ e traz no
// máximo TAMANHO_DA_PREVIA Oportunidades reais, com o total real (ADR 0001).
export async function consultarPrevia(cnpj, { fetch } = {}) {
  const alfanumericos = String(cnpj ?? "").replace(/[^A-Za-z0-9]/g, "");

  if (alfanumericos.length !== 14 || cnpjSemPontuacao(cnpj).length !== 14) {
    return {
      estado: "cnpj_invalido",
      mensagem: MENSAGENS_DA_PREVIA.cnpjIncompleto,
    };
  }

  let cadastro;

  try {
    cadastro = await buscarEmpresa(cnpj, { fetch });
  } catch (erro) {
    if (erro instanceof ErroDaApi && erro.status === 400) {
      return { estado: "cnpj_invalido", mensagem: erro.message };
    }
    if (erro instanceof ErroDaApi && erro.status === 404) {
      return {
        estado: "nao_encontrada",
        mensagem: MENSAGENS_DA_PREVIA.naoEncontrada,
      };
    }

    return { estado: "erro", mensagem: MENSAGENS_DA_PREVIA.erro };
  }

  try {
    const oportunidades = await buscarEditais(cadastro.empresa.cnpj, 1, {
      fetch,
      porPagina: TAMANHO_DA_PREVIA,
    });

    return formatarPreviaDaHome(
      cadastro,
      oportunidades,
      TAMANHO_DA_PREVIA,
      MENSAGENS_DA_PREVIA.semEditais,
    );
  } catch {
    return { estado: "erro", mensagem: MENSAGENS_DA_PREVIA.erro };
  }
}

// { [id]: resumo } dos editais que a IA resumiu (até 20 por pedido). O que
// falhar fica sem resumo: o cartão segue com o objeto original.
export async function buscarResumos(ids, { fetch } = {}) {
  const resumos = {};

  for (let inicio = 0; inicio < ids.length; inicio += RESUMOS_POR_PEDIDO) {
    try {
      const corpo = await chamar("/api/v1/editais/resumos", {
        fetch,
        metodo: "POST",
        corpo: { ids: ids.slice(inicio, inicio + RESUMOS_POR_PEDIDO) },
      });
      Object.assign(resumos, corpo?.resumos);
    } catch {
      // Segue com os próximos lotes.
    }
  }

  return resumos;
}

// O edital completo (GET /api/v1/editais/<id>): detalhe de um cartão do
// Funil que não está na página carregada de Oportunidades.
export function buscarEdital(id, opcoes = {}) {
  return chamar(`/api/v1/editais/${encodeURIComponent(id)}`, opcoes);
}

// Dispara a leitura de exigências do edital com IA.
export function lerExigencias(id, opcoes = {}) {
  return chamar(`/api/v1/editais/${encodeURIComponent(id)}/exigencias`, {
    ...opcoes,
    metodo: "POST",
  });
}

// Consulta as certidões federal, FGTS e trabalhista da empresa (leva até 2
// minutos): { certidoes, falhas }.
export function consultarCertidoes(cnpj, opcoes = {}) {
  return chamar(`/api/v1/empresas/${encodeURIComponent(cnpj)}/certidoes`, {
    ...opcoes,
    metodo: "POST",
  });
}

// { logado, empresa, aviso, marcados }. Não lança: sem sessão ou sem rede,
// comporta-se como visitante anônimo.
export async function carregarEmpresa({ fetch } = {}) {
  try {
    return comoEstado(await chamar(URL_DA_EMPRESA, { fetch }));
  } catch {
    return { ...ANONIMO };
  }
}

async function guardarMarcadosNoServidor(marcados, { fetch } = {}) {
  const corpo = await chamar(URL_DOS_MARCADOS, {
    fetch,
    metodo: "PUT",
    corpo: { marcados },
  });

  return corpo.marcados;
}

// Passa a acompanhar a empresa do CNPJ no painel. Se o servidor ainda não tem
// marcações, migra as marcações válidas salvas no navegador para esse CNPJ.
export async function acompanharEmpresa(cnpj, { fetch, storage } = {}) {
  const estado = comoEstado(
    await chamar(URL_DA_EMPRESA, {
      fetch,
      metodo: "PUT",
      corpo: { cnpj },
    }),
  );
  const doNavegador = lerDoArmazenamento(estado.empresa?.cnpj ?? cnpj, storage);
  const validos = normalizarMarcados(doNavegador);

  const servidorVazio = Object.keys(estado.marcados).length === 0;
  const temNoNavegador = Object.keys(validos).length > 0;

  if (servidorVazio && temNoNavegador) {
    estado.marcados = await guardarMarcadosNoServidor(validos, { fetch });
  }

  return estado;
}

export function deixarDeAcompanhar(opcoes = {}) {
  return chamar(URL_DA_EMPRESA, { ...opcoes, metodo: "DELETE" });
}

// O que esse CNPJ é para quem está na página: "conferindo" (ainda
// perguntando ao servidor), "anonimo" (não entrou), "minha" (a empresa que
// acompanha) ou "outra".
export function situacaoDaEmpresa(estado, cnpj) {
  if (estado === undefined) return "conferindo";
  if (!estado.logado) return "anonimo";

  return estado.empresa?.cnpj === cnpj ? "minha" : "outra";
}

// As marcações desse CNPJ: as guardadas no Shoyu, se é a empresa que a pessoa
// acompanha; senão, as do armazenamento local do navegador.
export function lerMarcados(estado, cnpj, { storage } = {}) {
  return situacaoDaEmpresa(estado, cnpj) === "minha"
    ? estado.marcados
    : lerDoArmazenamento(cnpj, storage);
}

// Guarda onde lerMarcados vai procurar. Lança ErroDaApi se o servidor recusar.
export async function guardarMarcados(
  estado,
  cnpj,
  marcados,
  { fetch, storage } = {},
) {
  if (situacaoDaEmpresa(estado, cnpj) === "minha") {
    return guardarMarcadosNoServidor(marcados, { fetch });
  }

  gravarNoArmazenamento(cnpj, marcados, storage);

  return marcados;
}

export function buscarFunil(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/funil", opcoes);
}

// etapa: uma das etapas do Funil, ou "descartado".
export function moverNoFunil(editalId, etapa, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/funil/${encodeURIComponent(editalId)}`, {
    ...opcoes,
    metodo: "PUT",
    corpo: { etapa },
  });
}

export function tirarDoFunil(editalId, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/funil/${encodeURIComponent(editalId)}`, {
    ...opcoes,
    metodo: "DELETE",
  });
}

// { avisos, nao_lidos } do Shoyu para a empresa.
export function buscarAvisos(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/avisos", opcoes);
}

export function marcarAvisoLido(avisoId, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/avisos/${encodeURIComponent(avisoId)}`, {
    ...opcoes,
    metodo: "PATCH",
    corpo: { lido: true },
  });
}

// O "aprovo" a uma pendência da sessão pública (issue #70): corpo
// { documentos: [tipos] } na convocação, { motivo } no recurso. Devolve
// { pendencia }.
export function aprovarPendencia(pendenciaId, corpo, opcoes = {}) {
  return chamar(
    `/api/v1/minha-empresa/pendencias/${encodeURIComponent(pendenciaId)}`,
    { ...opcoes, metodo: "POST", corpo },
  );
}

// { termos: { versao, aceito, aceito_em } } da empresa acompanhada.
export function buscarTermos(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/termos", opcoes);
}

// Registra o aceite da versão publicada dos Termos de Uso.
export function aceitarTermos(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/termos", { ...opcoes, metodo: "POST" });
}

// { credencial } do Compras.gov.br no cofre: null, ou tipo e CPF mascarado.
export function buscarCredencial(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/credencial", opcoes);
}

// dados: { tipo, cpf, senha, aviso_aceito }.
export function guardarCredencial(dados, opcoes = {}) {
  return chamar("/api/v1/minha-empresa/credencial", {
    ...opcoes,
    metodo: "PUT",
    corpo: dados,
  });
}

export function apagarCredencial(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/credencial", {
    ...opcoes,
    metodo: "DELETE",
  });
}

// { configuracoes } da empresa (issue #53): null, ou endereço,
// representante e banco.
export function buscarConfiguracoes(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/configuracoes", opcoes);
}

// dados: { endereco, representante, banco }; guarda tudo de uma vez.
export function guardarConfiguracoes(dados, opcoes = {}) {
  return chamar("/api/v1/minha-empresa/configuracoes", {
    ...opcoes,
    metodo: "PUT",
    corpo: dados,
  });
}

// { rascunho } da Proposta do edital (issue #57). dados: { itens, dados };
// guarda tudo de uma vez.
export function guardarRascunhoDaProposta(editalId, dados, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/propostas/${editalId}`, {
    ...opcoes,
    metodo: "PUT",
    corpo: dados,
  });
}

// O "aprovo" da Proposta (issue #88): guarda o rascunho que vai e aprova
// essa versão. { rascunho }, com a aprovacao.
export function aprovarProposta(editalId, dados, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/propostas/${editalId}`, {
    ...opcoes,
    metodo: "POST",
    corpo: dados,
  });
}

// O Piso novo de um item durante a disputa (issue #93): o Shoyu troca o
// valor final mínimo na plataforma. { disputa }.
export function mudarPisoNaDisputa(editalId, dados, opcoes = {}) {
  return chamar(`/api/v1/minha-empresa/disputa/${editalId}`, {
    ...opcoes,
    metodo: "PUT",
    corpo: dados,
  });
}

export function buscarSessaoNaPlataforma(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/sessao-na-plataforma", opcoes);
}

// Entra no Compras.gov.br, ou continua a entrada. dados: {} ou { codigo }
// (o do app gov.br, quando o gov.br pede).
export function entrarNaPlataforma(dados, opcoes = {}) {
  return chamar("/api/v1/minha-empresa/sessao-na-plataforma", {
    ...opcoes,
    metodo: "POST",
    corpo: dados,
  });
}

// O histórico das ações do Shoyu na plataforma (issue #97).
export function buscarAcoesNaPlataforma(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/acoes-na-plataforma", opcoes);
}

export function buscarDocumentos(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/documentos", opcoes);
}

// Envia (ou troca) o PDF de um documento; validade é AAAA-MM-DD, ou null
// para os que não vencem. Devolve o item, com a situação já recalculada.
export function enviarDocumento(tipo, arquivo, validade, opcoes = {}) {
  const parametros = new URLSearchParams({ nome: arquivo.name });
  if (validade) parametros.set("validade", validade);

  return chamar(
    `/api/v1/minha-empresa/documentos/${encodeURIComponent(tipo)}?${parametros}`,
    { ...opcoes, metodo: "PUT", pdf: arquivo },
  );
}

// Onde o navegador baixa o PDF guardado.
export function linkDoDocumento(tipo) {
  return `/api/v1/minha-empresa/documentos/${encodeURIComponent(tipo)}`;
}

// O ZIP com os documentos da empresa (GET /api/v1/minha-empresa/kit), como
// Blob. Lança ErroDaApi com a explicação (ex.: nenhum documento guardado).
export async function baixarKit({ fetch = globalThis.fetch } = {}) {
  const resposta = await fetch("/api/v1/minha-empresa/kit");

  if (!resposta.ok) {
    throw new ErroDaApi(
      resposta.status,
      await resposta.json().catch(() => null),
    );
  }

  return resposta.blob();
}

export function sair(opcoes = {}) {
  return chamar("/api/v1/sessao", { ...opcoes, metodo: "DELETE" });
}

// { chance } da empresa acompanhada, com o gate Pro no servidor: quem não
// é Pro recebe o bloqueio, sem número.
export function buscarChance(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/chance", opcoes);
}

// As chaves MCP da empresa (aba Acesso): listar, criar (a chave só aparece
// nessa resposta) e revogar. Erro da API lança ErroDaApi com a explicação.
export function buscarChavesMcp(opcoes = {}) {
  return chamar("/api/v1/minha-empresa/chaves-mcp", opcoes);
}

export function criarChaveMcp(nome, opcoes = {}) {
  return chamar("/api/v1/minha-empresa/chaves-mcp", {
    ...opcoes,
    metodo: "POST",
    corpo: { nome },
  });
}

export function revogarChaveMcp(id, opcoes = {}) {
  return chamar(
    `/api/v1/minha-empresa/chaves-mcp?id=${encodeURIComponent(id)}`,
    { ...opcoes, metodo: "DELETE" },
  );
}
