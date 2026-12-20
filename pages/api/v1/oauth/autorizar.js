import crypto from "node:crypto";
import oauthMcp from "models/oauth-mcp.js";
import sessao from "models/sessao.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import cookies from "infra/cookies.js";

// Tela de autorização do OAuth do MCP. Sem sessão do Shoyu, manda
// para o login com Google e volta para cá (destino interno). Com
// sessão, pede a confirmação da pessoa antes de emitir o código:
// é esse clique que liga o cliente (ChatGPT) à empresa dela.

function escapar(texto) {
  return String(texto ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(String.fromCharCode(34), "&quot;");
}

function confirmacaoDe(req, clienteId, desafio) {
  const token = cookies.lerCookie(req, sessao.COOKIE) || "";
  return crypto
    .createHash("sha256")
    .update(token + "." + clienteId + "." + desafio)
    .digest("hex");
}

function voltarComErro(res, enderecoDeRetorno, estado, erro) {
  const destino = new URL(enderecoDeRetorno);
  destino.searchParams.set("error", erro);
  if (estado) destino.searchParams.set("state", estado);
  res.setHeader("Location", destino.toString());
  return res.status(302).end();
}

async function pedidoValido(parametros) {
  const cliente = await oauthMcp.consultarCliente(parametros.client_id);
  if (!cliente) return null;
  if (!cliente.enderecosDeRetorno.includes(parametros.redirect_uri))
    return null;
  return cliente;
}

export default async function autorizar(req, res) {
  const parametros = req.method === "POST" ? req.body || {} : req.query || {};
  if (
    parametros.response_type !== "code" ||
    parametros.code_challenge_method !== "S256" ||
    !parametros.code_challenge
  ) {
    return res.status(400).json({
      error: "invalid_request",
      error_description: "É preciso response_type=code com PKCE S256.",
    });
  }
  const cliente = await pedidoValido(parametros);
  if (!cliente) {
    return res.status(400).json({ error: "invalid_client" });
  }
  const quem = await sessao.usuarioDaRequisicao(req);
  if (!quem) {
    if (req.method === "POST")
      return res.status(401).json({ error: "login_required" });
    const destino = encodeURIComponent(req.url);
    res.setHeader("Location", "/api/v1/login/google?destino=" + destino);
    return res.status(302).end();
  }
  const vinculo = await empresaDoUsuario.consultar(quem.id);
  if (!vinculo) {
    return voltarComErro(
      res,
      parametros.redirect_uri,
      parametros.state,
      "access_denied",
    );
  }
  if (req.method === "POST") {
    const esperado = confirmacaoDe(req, cliente.id, parametros.code_challenge);
    if (parametros.confirmacao !== esperado) {
      return res.status(400).json({ error: "invalid_request" });
    }
    if (parametros.decisao !== "autorizar") {
      return voltarComErro(
        res,
        parametros.redirect_uri,
        parametros.state,
        "access_denied",
      );
    }
    const codigo = await oauthMcp.criarCodigo({
      clienteId: cliente.id,
      usuarioId: quem.id,
      empresaId: vinculo.empresa.id,
      enderecoDeRetorno: parametros.redirect_uri,
      desafio: parametros.code_challenge,
    });
    const destino = new URL(parametros.redirect_uri);
    destino.searchParams.set("code", codigo);
    if (parametros.state) destino.searchParams.set("state", parametros.state);
    res.setHeader("Location", destino.toString());
    return res.status(302).end();
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "invalid_request" });
  }
  const ocultos = [
    "response_type",
    "client_id",
    "redirect_uri",
    "code_challenge",
    "code_challenge_method",
    "state",
    "scope",
  ]
    .filter((nome) => parametros[nome])
    .map(
      (nome) =>
        `<input type="hidden" name="${nome}" value="${escapar(parametros[nome])}" />`,
    )
    .join("");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Autorizar conexão · Shoyu</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.5">
<h1 style="font-size: 1.4rem">Autorizar conexão</h1>
<p><strong>${escapar(cliente.nome)}</strong> quer consultar os dados de
 <strong>${escapar(vinculo.empresa.nome)}</strong> no Shoyu, só para leitura:
 editais, itens, arquivos, atas e resultados.</p>
<p>Nada é alterado e nenhum aviso é enviado. Você pode revogar o
 acesso a qualquer momento apagando a conexão no cliente.</p>
<form method="post">${ocultos}
<input type="hidden" name="confirmacao" value="${confirmacaoDe(req, cliente.id, parametros.code_challenge)}" />
<button type="submit" name="decisao" value="autorizar" style="font-size: 1rem; padding: 0.6rem 1.2rem">Autorizar</button>
 <button type="submit" name="decisao" value="negar" style="font-size: 1rem; padding: 0.6rem 1.2rem">Negar</button>
</form></body></html>`);
}
