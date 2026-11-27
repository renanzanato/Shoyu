import edital from "models/edital.js";

// GET /api/v1/editais/<id>
//
// Devolve um edital completo: os dados dele, os itens, os arquivos, o
// arquivo_principal, os ramos, a Elegibilidade, a Confirmação na origem, a
// Garantia e os links. Quando o edital ainda está pendente de itens ou com
// arquivos adiados, hidrata sob demanda no PNCP (degradando com segurança).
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
