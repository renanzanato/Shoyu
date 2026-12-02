import sessaoNaPlataforma from "models/sessao-na-plataforma.js";
import sessao from "models/sessao.js";

// A Sessão na plataforma: o Shoyu logado no Compras.gov.br como a empresa
// (issue #96, ADR 0003).
//
// GET  /api/v1/minha-empresa/sessao-na-plataforma
//   { sessao: null | { estado, motivo, pronta_em, atualizada_em } }
// POST /api/v1/minha-empresa/sessao-na-plataforma
//   { } entra, ou continua a entrada que espera a aprovação no app gov.br.
//   { codigo: "123456" } continua com o código do app, quando o gov.br pede.
//   O código não fica guardado em lugar nenhum.
//
// Só no Plano pago: no gratuito, o POST responde 402 (models/planos.js).
//
// estado: entrando, aguardando_aprovacao, aguardando_codigo, pronta ou parou
// (com o motivo para a pessoa). Revogar é apagar a credencial
// (/api/v1/minha-empresa/credencial).

const METODOS = ["GET", "POST"];

async function rotaDaSessaoNaPlataforma(request, response) {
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
    const situacao =
      request.method === "POST"
        ? await sessaoNaPlataforma.entrar(quem.id, {
            codigo: request.body?.codigo,
          })
        : await sessaoNaPlataforma.situacao(quem.id);

    return response.status(200).json({ sessao: situacao });
  } catch (erro) {
    if (erro instanceof sessaoNaPlataforma.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de cuidar do acesso à plataforma.",
      });
    }

    // Plano gratuito: 402, com o preço e onde assinar.
    if (erro instanceof sessaoNaPlataforma.ErroDoPlano) {
      return response.status(402).json({ erro: erro.message });
    }

    if (erro instanceof sessaoNaPlataforma.ErroDaSessao) {
      return response.status(400).json({ erro: erro.message });
    }

    // Configuração (navegador ou cofre): o detalhe fica no log do servidor.
    if (
      erro instanceof sessaoNaPlataforma.ErroSemNavegador ||
      erro instanceof sessaoNaPlataforma.ErroDoCofre
    ) {
      console.error(erro.message);

      return response.status(503).json({
        erro: "O Shoyu não consegue entrar no Compras.gov.br agora. Tente de novo mais tarde.",
      });
    }

    throw erro;
  }
}

export default rotaDaSessaoNaPlataforma;
