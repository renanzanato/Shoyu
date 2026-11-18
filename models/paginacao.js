const POR_PAGINA_PADRAO = 20;
const POR_PAGINA_MAXIMO = 50;

const INTEIRO_POSITIVO = /^[1-9]\d*$/;

// Lê pagina e por_pagina da query string. Devolve os dois números e a lista
// de erros encontrados, no formato dos erros de filtro ({ filtro, mensagem }).
function ler({ pagina, por_pagina }) {
  const paginacao = { pagina: 1, porPagina: POR_PAGINA_PADRAO };
  const erros = [];

  if (pagina !== undefined && pagina !== "") {
    if (INTEIRO_POSITIVO.test(pagina)) {
      paginacao.pagina = Number(pagina);
    } else {
      erros.push({
        filtro: "pagina",
        mensagem: "pagina deve ser um número inteiro a partir de 1.",
      });
    }
  }

  if (por_pagina !== undefined && por_pagina !== "") {
    if (
      INTEIRO_POSITIVO.test(por_pagina) &&
      Number(por_pagina) <= POR_PAGINA_MAXIMO
    ) {
      paginacao.porPagina = Number(por_pagina);
    } else {
      erros.push({
        filtro: "por_pagina",
        mensagem: `por_pagina deve ser um número inteiro de 1 a ${POR_PAGINA_MAXIMO}.`,
      });
    }
  }

  return { paginacao, erros };
}

// Os campos de paginação da resposta.
function resposta(total, { pagina, porPagina }) {
  return {
    total,
    pagina,
    por_pagina: porPagina,
    total_paginas: Math.ceil(total / porPagina),
  };
}

exports.POR_PAGINA_MAXIMO = POR_PAGINA_MAXIMO;
exports.ler = ler;
exports.resposta = resposta;
