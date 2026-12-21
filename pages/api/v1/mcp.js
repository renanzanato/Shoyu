import catalogo from "models/catalogo.js";
import { chanceDaEmpresa } from "models/chance-da-empresa.js";
import chaveMcp from "models/chave-mcp.js";
import oauthMcp from "models/oauth-mcp.js";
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
    : chave.startsWith("shoyu_oauth_")
      ? await oauthMcp.autenticar(chave).catch(() => null)
      : await chaveMcp.autenticar(chave).catch(() => null);
  if (!homologacao && !doCliente) {
    const origem = oauthMcp.origemDaRequisicao(req);
    if (origem) {
      res.setHeader(
        "WWW-Authenticate",
        'Bearer resource_metadata="' +
          origem +
          '/.well-known/oauth-protected-resource/api/v1/mcp", scope="' +
          oauthMcp.ESCOPO +
          '"',
      );
    }
    return res.status(401).json({ erro: "Chave do MCP inválida ou ausente." });
  }
  const resposta = await mcp.tratarPedido(req.body, {
    buscar: catalogo.buscar,
    validar: catalogo.validar,
    detalhar: catalogo.buscarPorId,
    // O mesmo serviço do painel: gate Pro no servidor e a estimativa de
    // models/chance-de-vitoria.js, sem cálculo paralelo.
    estimarChance: async (argumentos) => ({
      ...(await chanceDaEmpresa(doCliente && doCliente.empresa_id)),
      edital_id: argumentos.edital_id,
      preco_pretendido: argumentos.preco_pretendido || null,
    }),
  });
  if (resposta === null) return res.status(202).end();
  return res.status(200).json(resposta);
}
