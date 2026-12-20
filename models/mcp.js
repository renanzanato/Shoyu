const crypto = require("node:crypto");

const { prepararLance } = require("./preparacao-de-lance");

const PROTOCOLO = "2025-03-26";

const FERRAMENTAS = [
  {
    name: "preparar_lance",
    description:
      "Prepara um lance sem enviar nada: calcula o piso a partir de custo e margem informados e sugere o proximo lance respeitando o piso e o decremento minimo quando conhecido. Somente leitura; exige confirmacao humana antes de qualquer lance e nunca lanca sozinho.",
    inputSchema: {
      type: "object",
      properties: {
        custo: { type: "number" },
        margem_percentual: { type: "number" },
        melhor_lance: { type: "number" },
        decremento_minimo: { type: "number" },
        posicao: { type: "integer" },
      },
      required: ["custo", "margem_percentual"],
      additionalProperties: false,
    },
  },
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
  {
    name: "detalhar_edital",
    description:
      "Detalhe completo de um edital pelo id, com itens e documentos.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "listar_itens_do_edital",
    description: "Itens de um edital pelo id.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "listar_documentos_do_edital",
    description: "Documentos e arquivos de um edital pelo id.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "estimar_chance_vitoria",
    description:
      "Somente leitura, exclusiva do plano Pro: estima a chance de vitoria da empresa da chave neste edital, com faixa provavel e base de pregoes semelhantes. Sem base suficiente, diz isso sem inventar numero. Quem nao e Pro recebe o bloqueio, sem numero.",
    inputSchema: {
      type: "object",
      properties: {
        edital_id: { type: "string" },
        preco_pretendido: { type: "number" },
      },
      required: ["edital_id"],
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

async function tratarPedido(
  pedido,
  { buscar, validar, detalhar, estimarChance },
) {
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
    const nome = pedido.params?.name;
    const argumentos = pedido.params?.arguments || {};
    try {
      let resultado;
      if (nome === "preparar_lance") {
        return prepararLance({
          custo: argumentos.custo,
          margemPercentual: argumentos.margem_percentual,
          melhorLance: argumentos.melhor_lance,
          decrementoMinimo: argumentos.decremento_minimo,
          posicao: argumentos.posicao,
        });
      }
      if (nome === "buscar_editais") {
        const { termo, pagina, por_pagina, ...resto } = argumentos;
        resultado = await buscar(validar({ ...resto, palavra: termo }), {
          pagina: Math.max(1, pagina || 1),
          porPagina: Math.min(50, Math.max(1, por_pagina || 20)),
        });
      } else if (
        [
          "detalhar_edital",
          "listar_itens_do_edital",
          "listar_documentos_do_edital",
        ].includes(nome)
      ) {
        if (!argumentos.id)
          return erro(pedido.id, -32602, "Informe o id do edital.");
        const edital = await detalhar(argumentos.id);
        if (!edital) return erro(pedido.id, -32602, "Edital não encontrado.");
        resultado =
          nome === "detalhar_edital"
            ? edital
            : nome === "listar_itens_do_edital"
              ? { id: edital.id, itens: edital.itens || [] }
              : {
                  id: edital.id,
                  documentos: edital.arquivos || edital.documentos || [],
                };
      } else if (nome === "estimar_chance_vitoria") {
        if (!argumentos.edital_id)
          return erro(pedido.id, -32602, "Informe o edital_id.");
        resultado = await estimarChance(argumentos);
      } else return erro(pedido.id, -32602, "Ferramenta desconhecida.");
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
        validacao ? e.message : "Falha ao executar a ferramenta.",
      );
    }
  }
  return erro(pedido.id, -32601, "Método desconhecido.");
}

module.exports = { tratarPedido, chaveConfere };
