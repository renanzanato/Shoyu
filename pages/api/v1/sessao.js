import sessao from "models/sessao.js";

// GET /api/v1/sessao: quem entrou ({ usuario }, ou usuario null). Cada
// consulta renova a sessão por mais 30 dias.
// DELETE /api/v1/sessao: sair.
async function rotaDaSessao(request, response) {
  response.setHeader("Cache-Control", "no-store");

  const token = request.cookies?.[sessao.NOME_DO_COOKIE];

  if (request.method === "GET") {
    const usuario = await sessao.usuarioDoToken(token);

    if (usuario) {
      response.setHeader("Set-Cookie", sessao.cookie(token));
    } else if (token) {
      response.setHeader("Set-Cookie", sessao.cookieApagado());
    }

    return response.status(200).json({ usuario });
  }

  if (request.method === "DELETE") {
    await sessao.apagar(token);
    response.setHeader("Set-Cookie", sessao.cookieApagado());

    return response.status(200).json({ usuario: null });
  }

  response.setHeader("Allow", "GET, DELETE");

  return response.status(405).json({ erro: "Método não permitido." });
}

export default rotaDaSessao;
