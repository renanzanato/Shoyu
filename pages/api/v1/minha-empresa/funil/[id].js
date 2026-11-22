import funil from "models/funil.js";
import sessao from "models/sessao.js";

// PUT    /api/v1/minha-empresa/funil/<edital_id>  { "etapa": "analisando" }
//        põe o edital na etapa; "descartado" é o "não me interessa"
// DELETE /api/v1/minha-empresa/funil/<edital_id>
//        tira do funil: o edital volta para a lista
const METODOS = ["PUT", "DELETE"];

async function itemDoFunil(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para usar o funil." });
  }

  const editalId = request.query.id;

  if (request.method === "DELETE") {
    await funil.remover(quem.id, editalId);

    return response.status(200).json({ edital_id: editalId, etapa: null });
  }

  let item;

  try {
    item = await funil.mover(quem.id, editalId, request.body?.etapa);
  } catch (erro) {
    if (!(erro instanceof funil.ErroEtapaInvalida)) throw erro;

    return response.status(400).json({ erro: erro.message });
  }

  if (item === null) {
    return response.status(404).json({
      erro: "Edital não encontrado, ou você ainda não escolheu a sua empresa.",
    });
  }

  return response.status(200).json(item);
}

export default itemDoFunil;
