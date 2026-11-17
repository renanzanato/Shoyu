import edital from "models/edital.js";
import filtro from "models/filtro.js";

const POR_PAGINA_PADRAO = 20;
const POR_PAGINA_MAXIMO = 50;

const INTEIRO_POSITIVO = /^[1-9]\d*$/;

// Lê pagina e por_pagina da query string. Devolve os dois números e a lista
// de erros encontrados.
function lerPaginacao({ pagina, por_pagina }) {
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

// GET /api/v1/editais?uf=SP&palavra=luva&prazo_dias=7&pagina=1&por_pagina=20
//
// Lista os editais abertos que passam pelos filtros, do prazo mais próximo
// para o mais distante. Os filtros aceitos estão em models/filtro.js.
async function editais(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  // O que não é paginação é filtro.
  const { pagina, por_pagina, ...entrada } = request.query;

  const { paginacao, erros } = lerPaginacao({ pagina, por_pagina });
  let filtros;

  try {
    filtros = filtro.validar(entrada);
  } catch (erro) {
    if (!(erro instanceof filtro.ErroDeValidacao)) throw erro;

    erros.push(...erro.erros);
  }

  if (erros.length > 0) {
    return response
      .status(400)
      .json({ erro: "Filtros inválidos.", detalhes: erros });
  }

  const resultado = await filtro.buscar(filtros, paginacao);

  response.status(200).json({
    total: resultado.total,
    pagina: paginacao.pagina,
    por_pagina: paginacao.porPagina,
    total_paginas: Math.ceil(resultado.total / paginacao.porPagina),
    // Os filtros como foram entendidos, inclusive os que valem por padrão.
    filtros,
    editais: resultado.editais.map((encontrado) => ({
      ...encontrado,
      ramos: edital.ramosComNome(encontrado.ramos),
    })),
  });
}

export default editais;
