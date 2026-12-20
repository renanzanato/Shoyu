import oauthMcp from "models/oauth-mcp.js";

// GET /.well-known/oauth-protected-resource[/api/v1/mcp] (reescrita)
export default async function metadadosRecurso(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "invalid_request" });
  }
  const origem = oauthMcp.origemDaRequisicao(req);
  if (!origem) return res.status(400).json({ error: "invalid_request" });
  return res.status(200).json(oauthMcp.metadadosDoRecurso(origem));
}
