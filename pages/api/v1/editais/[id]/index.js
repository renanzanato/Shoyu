import edital from "models/edital.js";

// GET /api/v1/editais/<id>
//
// Devolve um edital completo: os dados dele, os itens, os arquivos, os ramos
// e os links para o original.
async function detalhes(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const encontrado = await edital.buscarPorId(request.query.id);

  if (encontrado === null) {
    return response.status(404).json({ erro: "Edital não encontrado." });
  }

  response.status(200).json(encontrado);
}

export default detalhes;
