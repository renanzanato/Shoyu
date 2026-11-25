import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";

// PUT /api/v1/minha-empresa/marcados  { "marcados": { [documento]: { tem, validade } } }
//
// Troca as marcações manuais do checklist de quem entrou, para a empresa que
// ele escolheu (GET /api/v1/minha-empresa devolve). Valem para todos os editais.
async function marcados(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "PUT") {
    response.setHeader("Allow", "PUT");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para guardar as marcações." });
  }

  try {
    const guardados = await empresaDoUsuario.guardarMarcados(
      quem.id,
      request.body?.marcados,
    );

    return response.status(200).json({ marcados: guardados });
  } catch (erro) {
    if (erro instanceof empresaDoUsuario.ErroMarcadosInvalidos) {
      return response.status(400).json({ erro: erro.message });
    }

    if (erro instanceof empresaDoUsuario.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de marcar os documentos." });
    }

    throw erro;
  }
}

export default marcados;
