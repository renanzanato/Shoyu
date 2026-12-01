import avisos from "models/avisos.js";
import sessao from "models/sessao.js";

// PATCH /api/v1/minha-empresa/avisos/<aviso_id>  { "lido": true }
//
// Marca o aviso como lido. Só o Usuário da empresa do aviso pode.
async function avisoLido(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "PATCH") {
    response.setHeader("Allow", "PATCH");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver os avisos." });
  }

  if (request.body?.lido !== true) {
    return response
      .status(400)
      .json({ erro: 'Mande { "lido": true } para marcar como lido.' });
  }

  const aviso = await avisos.marcarLido(quem.id, request.query.id);

  if (!aviso) {
    return response.status(404).json({ erro: "Aviso não encontrado." });
  }

  return response.status(200).json(aviso);
}

export default avisoLido;
