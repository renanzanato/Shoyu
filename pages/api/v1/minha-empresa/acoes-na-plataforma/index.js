import acoesNaPlataforma from "models/acoes-na-plataforma.js";
import sessao from "models/sessao.js";

// O histórico das ações do Shoyu na plataforma (issue #97, ADR 0003).
//
// GET /api/v1/minha-empresa/acoes-na-plataforma
//   { acoes: [{ id, acao, descricao, detalhe, endereco, tem_tela, feita_em }] }
//   As 50 mais novas, na empresa que o Usuário acompanha. A foto de cada
//   uma vem por /api/v1/minha-empresa/acoes-na-plataforma/<id>.
//
// Só quem entregou a credencial vê.

async function rotaDoHistorico(request, response) {
  response.setHeader("Cache-Control", "no-store");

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
    const acoes = await acoesNaPlataforma.listar(quem.id);

    return response.status(200).json({ acoes });
  } catch (erro) {
    if (erro instanceof acoesNaPlataforma.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de ver o que o Shoyu fez na plataforma.",
      });
    }

    throw erro;
  }
}

export default rotaDoHistorico;
