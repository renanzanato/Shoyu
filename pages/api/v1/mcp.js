const catalogo = require("models/catalogo");
const mcp = require("models/mcp");

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  const chave = process.env.SHOYU_MCP_CHAVE;
  if (chave == null)
    return res
      .status(503)
      .json({ erro: "MCP ainda não configurado neste ambiente." });
  if (mcp.chaveConfere(req.headers.authorization, chave) === false)
    return res.status(401).json({ erro: "Chave do MCP inválida ou ausente." });
  const resposta = await mcp.tratarPedido(req.body, {
    buscar: catalogo.buscar,
    validar: catalogo.validar,
  });
  if (resposta === null) return res.status(202).end();
  return res.status(200).json(resposta);
}
