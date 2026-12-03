import { MENSAGENS_DA_PREVIA } from "models/cliente.js";
import empresa from "models/empresa.js";
import {
  cnpjCompleto,
  consultar,
  ErroLimiteDaPrevia,
  ipDaRequisicao,
} from "models/previa-da-home.js";

// POST /api/v1/previa  { "cnpj": "12.345.678/0001-90" }
//
// A Prévia da Home pública, que mora no site em Astro (ADR 0004): a empresa
// e no máximo 3 Oportunidades, já no formato da tela, com o total real. Até
// PREVIAS_POR_DIA (padrão 5) consultas por IP por dia de Brasília; depois,
// 429 com o convite para criar a conta. O site chama de outro domínio, então
// a rota responde ao CORS das origens em ORIGENS_DO_SITE.
//
// Erros: { erro } com o texto para a pessoa. 400 CNPJ inválido, 404 CNPJ que
// a Receita não conhece, 429 limite do dia (Retry-After), 502/503 consulta de
// CNPJ fora do ar ou no limite da fonte.

function origensDoSite() {
  return (process.env.ORIGENS_DO_SITE ?? "")
    .split(",")
    .map((origem) => origem.trim())
    .filter(Boolean);
}

function responderAoCors(request, response) {
  const origem = request.headers?.origin;

  if (origem && origensDoSite().includes(origem)) {
    response.setHeader("Access-Control-Allow-Origin", origem);
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Access-Control-Max-Age", "86400");
    response.setHeader("Vary", "Origin");
  }
}

async function previa(request, response) {
  responderAoCors(request, response);

  if (request.method === "OPTIONS") return response.status(204).end();

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST, OPTIONS");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const cnpj = request.body?.cnpj;

  if (!cnpjCompleto(cnpj)) {
    return response
      .status(400)
      .json({ erro: MENSAGENS_DA_PREVIA.cnpjIncompleto });
  }

  try {
    const resultado = await consultar(cnpj, { ip: ipDaRequisicao(request) });

    return response.status(200).json(resultado);
  } catch (erro) {
    if (erro instanceof ErroLimiteDaPrevia) {
      response.setHeader("Retry-After", String(erro.segundosParaTentarDeNovo));

      return response.status(429).json({ erro: erro.message });
    }
    if (erro instanceof empresa.ErroCnpjInvalido) {
      return response.status(400).json({ erro: erro.message });
    }
    if (erro instanceof empresa.ErroCnpjNaoEncontrado) {
      return response
        .status(404)
        .json({ erro: MENSAGENS_DA_PREVIA.naoEncontrada });
    }
    if (
      erro instanceof empresa.ErroLimiteDeUso ||
      erro instanceof empresa.ErroFonteIndisponivel
    ) {
      // Erro da fonte de CNPJ: o detalhe fica no log, a pessoa lê um texto neutro.
      console.error("Prévia da Home:", erro);

      return response
        .status(erro instanceof empresa.ErroLimiteDeUso ? 503 : 502)
        .json({ erro: MENSAGENS_DA_PREVIA.erro });
    }

    throw erro;
  }
}

export default previa;
