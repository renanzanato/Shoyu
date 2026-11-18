import edital from "models/edital.js";
import filtro from "models/filtro.js";
import paginacaoDaUrl from "models/paginacao.js";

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

  const { paginacao, erros } = paginacaoDaUrl.ler({ pagina, por_pagina });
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
    ...paginacaoDaUrl.resposta(resultado.total, paginacao),
    // Os filtros como foram entendidos, inclusive os que valem por padrão.
    filtros,
    editais: resultado.editais.map((encontrado) => ({
      ...encontrado,
      ramos: edital.ramosComNome(encontrado.ramos),
    })),
  });
}

export default editais;
