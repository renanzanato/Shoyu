import disputa from "models/disputa.js";
import sessao from "models/sessao.js";

// A disputa de um edital (issue #93): os lances que o Shoyu leu na fase de
// lances e o Piso de cada item.
//
// GET /api/v1/minha-empresa/disputa/<edital_id>
//   { disputa: null | { itens: [{ numero_item, melhor_lance, meu_lance,
//     posicao, piso, lido_em }] } }  (null: o Shoyu ainda não leu lances)
// PUT /api/v1/minha-empresa/disputa/<edital_id>  { numero_item, piso }
//   Muda o Piso do item: o Shoyu troca na hora o valor final mínimo do
//   lance automático no Compras.gov.br e grava no histórico. Devolve a
//   disputa. 400 com o motivo: item fora da disputa, Proposta que o Shoyu
//   não enviou, Piso que não é maior que zero ou maior que o lance atual da
//   empresa. 409 quando a plataforma não deixou (sessão, ocupada, parou).
//
// É de quem entregou a credencial, para a empresa que ele acompanha: 409
// sem empresa.

const METODOS = ["GET", "PUT"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rotaDaDisputa(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para acompanhar a disputa." });
  }

  const editalId = request.query.edital_id;

  if (typeof editalId !== "string" || !UUID.test(editalId)) {
    return response.status(404).json({ erro: "Edital não encontrado." });
  }

  try {
    const resposta =
      request.method === "GET"
        ? await disputa.doEdital(quem.id, editalId)
        : await disputa.mudarPiso(quem.id, editalId, request.body ?? {});

    return response.status(200).json({ disputa: resposta });
  } catch (erro) {
    if (erro instanceof disputa.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de acompanhar a disputa." });
    }

    if (erro instanceof disputa.ErroNaDisputa) {
      return response.status(erro.conflito ? 409 : 400).json({
        erro: erro.message,
      });
    }

    throw erro;
  }
}

export default rotaDaDisputa;
