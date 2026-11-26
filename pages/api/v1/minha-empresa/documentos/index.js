import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";

// GET /api/v1/minha-empresa/documentos
//
// Os documentos que quem entrou guarda para a empresa que acompanha:
// { documentos: [{ tipo, nome, temValidade, comoObter, enviado, situacao }],
//   resumo: { valida, vence_em_breve, vencida, faltando } }.
// A situação é a de agora, calculada a cada pedido.
async function documentos(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para guardar os documentos." });
  }

  try {
    return response
      .status(200)
      .json(await empresaDoUsuario.listarDocumentos(quem.id));
  } catch (erro) {
    if (erro instanceof empresaDoUsuario.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de enviar os documentos." });
    }

    throw erro;
  }
}

export default documentos;
