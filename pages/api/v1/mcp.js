import catalogo from "models/catalogo.js";
import chaveMcp from "models/chave-mcp.js";
import limite from "infra/limite-de-uso.js";
import mcp from "models/mcp.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ erro: "Use POST." });
  if (!limite.permitido("mcp:" + limite.ipDaRequisicao(req), 120, 60000))
    return res
      .status(429)
      .json({ erro: "Muitos pedidos. Tente de novo em um minuto." });
  const cabecalho = req.headers.authorization || "";
  const chave = String(cabecalho).split(" ").pop();
  const deAmbiente = process.env.SHOYU_MCP_CHAVE;
  const homologacao = deAmbiente && mcp.chaveConfere(cabecalho, deAmbiente);
  const doCliente = homologacao
    ? null
    : await chaveMcp.autenticar(chave).catch(() => null);
  if (!homologacao && !doCliente)
    return res.status(401).json({ erro: "Chave do MCP inválida ou ausente." });
  const resposta = await mcp.tratarPedido(req.body, {
    buscar: catalogo.buscar,
    validar: catalogo.validar,
    detalhar: catalogo.buscarPorId,
  });
  if (resposta === null) return res.status(202).end();
  return res.status(200).json(resposta);
}
