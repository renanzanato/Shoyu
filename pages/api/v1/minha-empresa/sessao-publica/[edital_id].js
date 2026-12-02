import sessaoPublica from "models/sessao-publica.js";
import sessao from "models/sessao.js";

// O que o Shoyu leu na sessão pública de um edital, na empresa de quem
// entrou (issue #70, ADR 0003).
//
// GET /api/v1/minha-empresa/sessao-publica/<edital_id>
//   { mensagens: [{ autor, texto, enviada_em, para_a_empresa, lida_em }],
//     pendencias: [{ id, tipo, prazo, estado, assunto, documentos, ... }] }
//
// Só de quem entregou a credencial, para a empresa que ele acompanha: de
// outro Usuário, as listas vêm vazias.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function rotaDaSessaoPublicaDoEdital(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver a sessão pública." });
  }

  const editalId = request.query.edital_id;

  if (typeof editalId !== "string" || !UUID.test(editalId)) {
    return response.status(404).json({ erro: "Edital não encontrado." });
  }

  try {
    return response
      .status(200)
      .json(await sessaoPublica.doEdital(quem.id, editalId));
  } catch (erro) {
    if (erro instanceof sessaoPublica.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de ver a sessão pública.",
      });
    }

    throw erro;
  }
}

export default rotaDaSessaoPublicaDoEdital;
