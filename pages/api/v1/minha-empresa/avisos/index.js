import avisos from "models/avisos.js";
import sessao from "models/sessao.js";

// GET /api/v1/minha-empresa/avisos
//
// O que o Shoyu avisou à empresa de quem entrou, do mais novo para o mais
// antigo: { avisos: [...], nao_lidos }. Hoje, só o resultado de um edital
// do Funil (models/avisos.js).
async function rotaDosAvisos(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver os avisos." });
  }

  const { empresaId, avisos: lista, nao_lidos } = await avisos.listar(quem.id);

  if (!empresaId) {
    return response
      .status(409)
      .json({ erro: "Escolha a sua empresa antes de ver os avisos." });
  }

  return response.status(200).json({ avisos: lista, nao_lidos });
}

export default rotaDosAvisos;
