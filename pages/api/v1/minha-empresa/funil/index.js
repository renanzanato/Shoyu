import funil from "models/funil.js";
import sessao from "models/sessao.js";

// GET /api/v1/minha-empresa/funil
//
// O funil de quem entrou, na empresa que ele acompanha:
// { etapas: [{ id, nome }], itens: [...], descartados: [...] }.
// Cada item (e cada descartado) traz a etapa e os dados do edital para o
// cartão.
async function rotaDoFunil(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver o funil." });
  }

  const { empresaId, itens, descartados } = await funil.listar(quem.id);

  if (!empresaId) {
    return response
      .status(409)
      .json({ erro: "Escolha a sua empresa antes de montar o funil." });
  }

  return response
    .status(200)
    .json({ etapas: funil.ETAPAS, itens, descartados });
}

export default rotaDoFunil;
