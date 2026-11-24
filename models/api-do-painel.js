// As chamadas que o painel (/app) faz à API do Shoyu. Roda no
// navegador; o fetch vem de fora para os testes poderem simular a API.

export class ErroDaApi extends Error {
  constructor(status, corpo) {
    super(corpo?.erro ?? `A API respondeu ${status}.`);
    this.status = status;
  }
}

// corpo vai como JSON; pdf (um File ou Blob), cru.
async function chamar(fetch, url, { metodo = "GET", corpo, pdf } = {}) {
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

const POR_PAGINA = 30;

// Acha a empresa na Receita (e cadastra no Shoyu): { empresa, aviso }.
export function buscarEmpresa(cnpj, { fetch }) {
  return chamar(fetch, "/api/v1/empresas", { metodo: "POST", corpo: { cnpj } });
}

// Passa a acompanhar a empresa: { empresa, aviso, marcados }.
export function acompanharEmpresa(cnpj, { fetch }) {
  return chamar(fetch, "/api/v1/minha-empresa", {
    metodo: "PUT",
    corpo: { cnpj },
  });
}

export function deixarDeAcompanhar({ fetch }) {
  return chamar(fetch, "/api/v1/minha-empresa", { metodo: "DELETE" });
}

// Uma página dos editais da empresa, como a API devolve.
export function buscarEditais(cnpj, pagina, { fetch }) {
  return chamar(
    fetch,
    `/api/v1/empresas/${encodeURIComponent(cnpj)}/oportunidades?por_pagina=${POR_PAGINA}&pagina=${pagina}`,
  );
}

// { [id]: resumo } dos editais que a IA resumiu (até 20 por pedido). O que
// falhar fica sem resumo: o cartão segue com o objeto original.
export async function buscarResumos(ids, { fetch }) {
  const resumos = {};

  for (let inicio = 0; inicio < ids.length; inicio += 20) {
    try {
      const corpo = await chamar(fetch, "/api/v1/editais/resumos", {
        metodo: "POST",
        corpo: { ids: ids.slice(inicio, inicio + 20) },
      });
      Object.assign(resumos, corpo?.resumos);
    } catch {
      // Segue com os próximos.
    }
  }

  return resumos;
}

// O edital completo (GET /api/v1/editais/<id>): o detalhe de um cartão do
// funil que não está na página carregada de Oportunidades.
export function buscarEdital(id, { fetch }) {
  return chamar(fetch, `/api/v1/editais/${encodeURIComponent(id)}`);
}

export function buscarFunil({ fetch }) {
  return chamar(fetch, "/api/v1/minha-empresa/funil");
}

// etapa: uma das etapas do funil, ou "descartado".
export function moverNoFunil(editalId, etapa, { fetch }) {
  return chamar(
    fetch,
    `/api/v1/minha-empresa/funil/${encodeURIComponent(editalId)}`,
    { metodo: "PUT", corpo: { etapa } },
  );
}

export function tirarDoFunil(editalId, { fetch }) {
  return chamar(
    fetch,
    `/api/v1/minha-empresa/funil/${encodeURIComponent(editalId)}`,
    { metodo: "DELETE" },
  );
}

export function buscarDocumentos({ fetch }) {
  return chamar(fetch, "/api/v1/minha-empresa/documentos");
}

// Envia (ou troca) o PDF de um documento; validade é AAAA-MM-DD, ou null
// para os que não vencem. Devolve o item, com a situação já recalculada.
export function enviarDocumento(tipo, arquivo, validade, { fetch }) {
  const parametros = new URLSearchParams({ nome: arquivo.name });
  if (validade) parametros.set("validade", validade);

  return chamar(
    fetch,
    `/api/v1/minha-empresa/documentos/${encodeURIComponent(tipo)}?${parametros}`,
    { metodo: "PUT", pdf: arquivo },
  );
}

// Onde o navegador baixa o PDF guardado.
export function linkDoDocumento(tipo) {
  return `/api/v1/minha-empresa/documentos/${encodeURIComponent(tipo)}`;
}

export function sair({ fetch }) {
  return chamar(fetch, "/api/v1/sessao", { metodo: "DELETE" });
}

// Consulta as certidões federal, FGTS e trabalhista da empresa (leva até 2
// minutos): { certidoes, falhas }. Só quando a API de oportunidades avisa
// (consultar_certidoes), para não pagar consulta à toa.
export function consultarCertidoes(cnpj, { fetch }) {
  return chamar(
    fetch,
    `/api/v1/empresas/${encodeURIComponent(cnpj)}/certidoes`,
    { metodo: "POST" },
  );
}
