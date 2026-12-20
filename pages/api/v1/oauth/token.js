import oauthMcp from "models/oauth-mcp.js";

// Troca do código (com verificador PKCE) e renovação com rotação.
// Cliente público: sem segredo, a prova é o PKCE e o token anterior.
export default async function token(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "invalid_request" });
  }
  res.setHeader("Cache-Control", "no-store");
  const corpo = req.body || {};
  if (corpo.grant_type === "authorization_code") {
    if (
      !corpo.code ||
      !corpo.client_id ||
      !corpo.redirect_uri ||
      !corpo.code_verifier
    ) {
      return res.status(400).json({
        error: "invalid_request",
        error_description:
          "Faltam code, client_id, redirect_uri ou code_verifier.",
      });
    }
    const tokens = await oauthMcp.trocarCodigo({
      codigo: corpo.code,
      clienteId: corpo.client_id,
      enderecoDeRetorno: corpo.redirect_uri,
      verificador: corpo.code_verifier,
    });
    if (!tokens) return res.status(400).json({ error: "invalid_grant" });
    return res.status(200).json(tokens);
  }
  if (corpo.grant_type === "refresh_token") {
    if (!corpo.refresh_token || !corpo.client_id) {
      return res.status(400).json({ error: "invalid_request" });
    }
    const tokens = await oauthMcp.renovar({
      tokenDeRenovacao: corpo.refresh_token,
      clienteId: corpo.client_id,
    });
    if (!tokens) return res.status(400).json({ error: "invalid_grant" });
    return res.status(200).json(tokens);
  }
  return res.status(400).json({ error: "unsupported_grant_type" });
}
