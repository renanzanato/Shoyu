import resumo from "models/resumo.js";

// POST /api/v1/editais/resumos  { "ids": ["<id>", ...] }
//
// Resume com IA os editais pedidos que ainda não têm resumo e devolve
// { resumos: { [id]: resumo ou null } } (ver models/resumo.js,
// resumirEditais). A página chama para os editais que aparecem na tela
// depois da busca por CNPJ: a coleta não resume nada. É POST porque pode
// gastar a IA.

// 20 editais, 5 por vez na IA.
export const config = { maxDuration: 60 };

async function resumir(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const ids = request.body?.ids;

  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > resumo.POR_PEDIDO_NO_MAXIMO
  ) {
    return response.status(400).json({
      erro: `Envie "ids": uma lista de 1 a ${resumo.POR_PEDIDO_NO_MAXIMO} ids de editais.`,
    });
  }

  response.status(200).json({ resumos: await resumo.resumirEditais(ids) });
}

export default resumir;
