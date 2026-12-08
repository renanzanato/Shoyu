import termos from "models/termos.js";
import sessao from "models/sessao.js";

// O aceite dos Termos de Uso da empresa que o Usuário acompanha (issue #73).
//
// GET  /api/v1/minha-empresa/termos
//   { termos: { versao, aceito, aceito_em } }
// POST /api/v1/minha-empresa/termos
//   Registra o aceite da versão publicada. Aceitar de novo não muda a data.
//
// Sem esse aceite, o cofre não guarda a credencial.

const METODOS = ["GET", "POST"];

async function rotaDosTermos(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para aceitar os Termos de Uso." });
  }

  try {
    const aceite =
      request.method === "POST"
        ? await termos.aceitar(quem.id)
        : await termos.daEmpresa(quem.id);

    return response.status(200).json({ termos: aceite });
  } catch (erro) {
    if (erro instanceof termos.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de aceitar os Termos de Uso.",
      });
    }

    throw erro;
  }
}

export default rotaDosTermos;
