import cofre from "models/cofre.js";
import sessao from "models/sessao.js";

// A credencial do Compras.gov.br no cofre (issue #69, ADR 0003).
//
// GET    /api/v1/minha-empresa/credencial
//   { credencial: null | { tipo, cpf (mascarado), guardada_em, aviso_aceito_em } }
// PUT    /api/v1/minha-empresa/credencial
//   { tipo: "govbr" | "colaborador", cpf, senha, aviso_aceito: true }
//   Guarda ou troca. Sem aceitar o aviso de acesso, não guarda.
// DELETE /api/v1/minha-empresa/credencial
//   Revoga: o cofre esquece a credencial na hora.
//
// A senha nunca volta, nem o CPF inteiro. Nenhum erro daqui leva o corpo.

const METODOS = ["GET", "PUT", "DELETE"];

async function executar(request, usuarioId) {
  if (request.method === "PUT") {
    const corpo = request.body ?? {};

    return cofre.guardar(usuarioId, {
      tipo: corpo.tipo,
      cpf: corpo.cpf,
      senha: corpo.senha,
      avisoAceito: corpo.aviso_aceito,
    });
  }

  if (request.method === "DELETE") {
    await cofre.apagar(usuarioId);

    return null;
  }

  return cofre.situacao(usuarioId);
}

async function rotaDaCredencial(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para cuidar do acesso à plataforma." });
  }

  try {
    const credencial = await executar(request, quem.id);

    return response.status(200).json({ credencial });
  } catch (erro) {
    if (erro instanceof cofre.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de cuidar do acesso à plataforma.",
      });
    }

    if (erro instanceof cofre.ErroDeCredencial) {
      return response.status(400).json({ erro: erro.message });
    }

    // O detalhe (chave ausente ou trocada) fica no log do servidor; a
    // mensagem dele nunca leva a credencial (infra/cofre.js).
    if (erro instanceof cofre.ErroDoCofre) {
      console.error(erro.message);

      return response.status(503).json({
        erro: "O cofre está fora do ar agora. Tente de novo mais tarde.",
      });
    }

    throw erro;
  }
}

export default rotaDaCredencial;
