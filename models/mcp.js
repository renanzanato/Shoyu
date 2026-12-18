const crypto = require("node:crypto");

const PROTOCOLO = "2025-03-26";

const FERRAMENTAS = [
  {
    name: "buscar_editais",
    description:
      "Busca editais de compras do governo na base viva do Shoyu, com filtros e paginação.",
    inputSchema: {
      type: "object",
      properties: {
        termo: { type: "string" },
        uf: { type: "string" },
        pagina: { type: "integer", minimum: 1 },
        por_pagina: { type: "integer", minimum: 1, maximum: 50 },
      },
      additionalProperties: true,
    },
  },
];

function chaveConfere(cabecalho, chaveEsperada) {
  if (cabecalho == null || chaveEsperada == null) return false;
  const enviada = String(cabecalho).split(" ").pop();
  const a = crypto.createHash("sha256").update(enviada).digest();
  const b = crypto.createHash("sha256").update(String(chaveEsperada)).digest();
  return crypto.timingSafeEqual(a, b);
}

const resposta = (id, result) => ({ jsonrpc: "2.0", id, result });
const erro = (id, code, message) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});

async function tratarPedido(pedido, { buscar, validar }) {
  if (pedido == null || pedido.jsonrpc !== "2.0" || pedido.method == null)
    return erro(pedido?.id ?? null, -32600, "Pedido JSON-RPC inválido.");
  if (pedido.id === undefined) return null;
  if (pedido.method === "initialize")
    return resposta(pedido.id, {
      protocolVersion: PROTOCOLO,
      capabilities: { tools: {} },
      serverInfo: { name: "shoyu", version: "0.1.0" },
    });
  if (pedido.method === "ping") return resposta(pedido.id, {});
  if (pedido.method === "tools/list")
    return resposta(pedido.id, { tools: FERRAMENTAS });
  if (pedido.method === "tools/call") {
    if (pedido.params?.name !== "buscar_editais")
      return erro(pedido.id, -32602, "Ferramenta desconhecida.");
    try {
      const resultado = await buscar(validar(pedido.params?.arguments || {}));
      return resposta(pedido.id, {
        content: [{ type: "text", text: JSON.stringify(resultado) }],
        structuredContent: resultado,
      });
    } catch (e) {
      const validacao =
        e?.nome === "ValidationError" || e?.name === "ValidationError";
      return erro(
        pedido.id,
        validacao ? -32602 : -32000,
        validacao ? e.message : "Falha ao buscar editais.",
      );
    }
  }
  return erro(pedido.id, -32601, "Método desconhecido.");
}

module.exports = { tratarPedido, chaveConfere, FERRAMENTAS, PROTOCOLO };
