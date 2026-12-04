import rascunhoDaProposta from "models/rascunho-da-proposta.js";
import sessao from "models/sessao.js";

// O rascunho da Proposta de um edital (issue #57), que a página de
// proposta abre e guarda enquanto a pessoa edita.
//
// GET /api/v1/minha-empresa/propostas/<edital_id>
//   { rascunho: null | {
//       itens: [{ numero_item, preco, marca }],
//       dados: { endereco, email, telefone, representante, cpf, banco },
//       aprovacao: null | { aprovada, aprovado_em, mudancas: [texto] } } }
// PUT /api/v1/minha-empresa/propostas/<edital_id>  (o mesmo formato)
//   Guarda tudo de uma vez. O preço vem como número ou como digitado
//   ("R$ 1.234,50"); item sem preço nem marca sai. 400 com o motivo: item
//   que não existe no edital, preço que não é maior que zero, item só de
//   ME/EPP para outra empresa, prazo vencido.
// POST /api/v1/minha-empresa/propostas/<edital_id>  (o mesmo formato)
//   O "aprovo" (issue #88): guarda como o PUT e aprova essa versão. 400
//   também sem item com preço. A Aprovação deixa de valer (aprovada: false,
//   com o que mudou) quando o rascunho muda ou o edital é retificado.
//
// É de quem guardou, para a empresa que ele acompanha: 409 sem empresa.

const METODOS = ["GET", "PUT", "POST"];
const ACOES = {
  PUT: rascunhoDaProposta.guardar,
  POST: rascunhoDaProposta.aprovar,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rotaDoRascunhoDaProposta(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para montar a proposta." });
  }

  const editalId = request.query.edital_id;

  if (typeof editalId !== "string" || !UUID.test(editalId)) {
    return response.status(404).json({ erro: "Edital não encontrado." });
  }

  try {
    const rascunho =
      request.method === "GET"
        ? await rascunhoDaProposta.consultar(quem.id, editalId)
        : await ACOES[request.method](quem.id, editalId, request.body);

    return response.status(200).json({ rascunho });
  } catch (erro) {
    if (erro instanceof rascunhoDaProposta.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de montar a proposta.",
      });
    }

    if (erro instanceof rascunhoDaProposta.ErroEditalNaoEncontrado) {
      return response.status(404).json({ erro: erro.message });
    }

    if (erro instanceof rascunhoDaProposta.ErroNoRascunho) {
      return response.status(400).json({ erro: erro.message });
    }

    throw erro;
  }
}

export default rotaDoRascunhoDaProposta;
