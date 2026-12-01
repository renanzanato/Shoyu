import acoesNaPlataforma from "models/acoes-na-plataforma.js";
import sessao from "models/sessao.js";

// A foto da tela de uma ação do Shoyu na plataforma (issue #97).
//
// GET /api/v1/minha-empresa/acoes-na-plataforma/<acao_id>
//   A imagem (JPEG), com a senha, o CPF e o código cobertos.
//
// Só quem entregou a credencial vê; de outro Usuário, 404.

export const config = { api: { responseLimit: false } };

async function rotaDaTela(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver o que ele fez na plataforma." });
  }

  try {
    const tela = await acoesNaPlataforma.tela(quem.id, request.query.acao_id);

    if (!tela) {
      return response.status(404).json({ erro: "Essa tela não existe." });
    }

    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("Content-Type", "image/jpeg");

    return response.status(200).send(tela);
  } catch (erro) {
    if (erro instanceof acoesNaPlataforma.ErroSemEmpresaAcompanhada) {
      return response.status(404).json({ erro: "Essa tela não existe." });
    }

    throw erro;
  }
}

export default rotaDaTela;
