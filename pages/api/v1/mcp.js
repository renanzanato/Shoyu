import catalogo from "models/catalogo.js";
import database from "infra/database.js";
import { estimarChanceVitoria } from "models/chance-de-vitoria.js";
import { assinaturaEhPro, precoProConfigurado } from "models/plano-pro.js";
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
    estimarChance: async (argumentos) => {
      const empresaId = doCliente && doCliente.empresa_id;
      let assinatura = null;
      if (empresaId) {
        const resultado = await database.query({
          text: "SELECT situacao, valida_ate FROM assinaturas WHERE empresa_id = $1",
          values: [empresaId],
        });
        assinatura = resultado.rows[0] || null;
      }
      if (!assinaturaEhPro(assinatura)) {
        return {
          estado: "bloqueado_plano_pro",
          chance: null,
          faixa: null,
          edital_id: argumentos.edital_id,
          preco_pro_centavos: precoProConfigurado(),
          mensagem:
            "A chance de vitoria e exclusiva do plano Pro. Sem assinatura Pro ativa, nenhum numero e mostrado.",
        };
      }
      return {
        ...estimarChanceVitoria({ semelhantes: 0 }),
        edital_id: argumentos.edital_id,
        preco_pretendido: argumentos.preco_pretendido || null,
        dados_faltantes: [
          "historico de pregoes encerrados do segmento (vencedor, valor homologado, participantes, desconto vencedor)",
        ],
      };
    },
  });
  if (resposta === null) return res.status(202).end();
  return res.status(200).json(resposta);
}
