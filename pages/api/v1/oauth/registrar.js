import oauthMcp from "models/oauth-mcp.js";

// Registro dinâmico de cliente (RFC 7591), como o ChatGPT faz ao
// conectar: cliente público, sem segredo, preso aos endereços de
// retorno declarados e ao PKCE S256 na autorização.
export default async function registrar(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "invalid_request" });
  }
  const corpo = req.body || {};
  const enderecos = corpo.redirect_uris;
  if (
    !Array.isArray(enderecos) ||
    enderecos.length === 0 ||
    enderecos.length > 5 ||
    !enderecos.every((e) => oauthMcp.enderecoDeRetornoValido(e))
  ) {
    return res.status(400).json({
      error: "invalid_redirect_uri",
      error_description: "redirect_uris precisa trazer endereços https.",
    });
  }
  const nome = String(corpo.client_name || "Cliente MCP").slice(0, 120);
  const cliente = await oauthMcp.registrarCliente({
    nome,
    enderecosDeRetorno: enderecos,
  });
  return res.status(201).json({
    client_id: cliente.id,
    client_name: cliente.nome,
    redirect_uris: cliente.enderecosDeRetorno,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: oauthMcp.ESCOPO,
  });
}
