import { chanceDaEmpresa } from "models/chance-da-empresa.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import sessao from "models/sessao.js";

// GET /api/v1/minha-empresa/chance
//
// A chance de vitória da empresa de quem entrou, para o painel
// (Oportunidades, detalhe do edital e Funil): { chance }. O gate do plano
// Pro é do servidor, a partir da sessão e da empresa acompanhada: quem não
// é Pro recebe o bloqueio, sem número; quem é Pro recebe a estimativa do
// mesmo serviço do MCP (models/chance-da-empresa.js), hoje sem base
// suficiente. Sem sessão, 401; sem empresa escolhida, 409.
async function rotaDaChance(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para ver a chance de vitória." });
  }

  let empresa;

  try {
    empresa = await empresaDoUsuario.exigirEmpresa(quem.id);
  } catch (erro) {
    if (erro instanceof empresaDoUsuario.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de ver a chance." });
    }

    throw erro;
  }

  return response
    .status(200)
    .json({ chance: await chanceDaEmpresa(empresa.id) });
}

export default rotaDaChance;
