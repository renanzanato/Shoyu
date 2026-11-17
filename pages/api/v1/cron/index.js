import { timingSafeEqual } from "node:crypto";
import coleta from "models/coleta.js";

// Só quem conhece o CRON_SECRET pode disparar a coleta. O segredo vem no
// cabeçalho "Authorization: Bearer <segredo>".
function estaAutorizado(request) {
  const segredo = process.env.CRON_SECRET;

  // Sem segredo configurado ninguém entra: melhor o cron parar de rodar do
  // que o endpoint ficar aberto.
  if (!segredo) return false;

  const recebido = Buffer.from(request.headers.authorization ?? "");
  const esperado = Buffer.from(`Bearer ${segredo}`);

  // timingSafeEqual compara sem revelar, pelo tempo de resposta, quantos
  // caracteres do segredo o visitante acertou.
  return (
    recebido.length === esperado.length && timingSafeEqual(recebido, esperado)
  );
}

const MODOS = ["completa", "incremental"];

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function cron(request, response) {
  if (!estaAutorizado(request)) {
    return response.status(401).json({ erro: "Não autorizado." });
  }

  if (!["GET", "POST"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const { limiteDePaginas, paginaInicial, coletaId, modo, modalidade } =
    request.query;
  const opcoes = {};

  // "completa" (o padrão) percorre todos os editais abertos; "incremental"
  // só o que o PNCP atualizou desde a última coleta.
  if (modo !== undefined) {
    if (!MODOS.includes(modo)) {
      return response
        .status(400)
        .json({ erro: `modo deve ser ${MODOS.join(" ou ")}.` });
    }

    opcoes.modo = modo;
  }

  // Na incremental, a modalidade por onde continuar o lote.
  if (modalidade !== undefined) {
    if (!coleta.MODALIDADES.map(String).includes(modalidade)) {
      return response.status(400).json({
        erro: `modalidade deve ser um código do PNCP, de ${coleta.MODALIDADES[0]} a ${coleta.MODALIDADES.at(-1)}.`,
      });
    }

    opcoes.modalidade = Number(modalidade);
  }

  // Para testes rápidos e para a coleta em lotes:
  // /api/v1/cron?limiteDePaginas=5&paginaInicial=6&coletaId=<id>
  for (const [nome, valor] of Object.entries({
    limiteDePaginas,
    paginaInicial,
  })) {
    if (valor === undefined) continue;

    if (!/^[1-9]\d*$/.test(valor)) {
      return response
        .status(400)
        .json({ erro: `${nome} deve ser um número inteiro positivo.` });
    }

    opcoes[nome] = Number(valor);
  }

  if (coletaId !== undefined) {
    if (!FORMATO_DE_UUID.test(coletaId)) {
      return response.status(400).json({ erro: "coletaId inválido." });
    }

    opcoes.coletaId = coletaId;
  }

  let resultado;

  try {
    resultado = await coleta.executar(opcoes);
  } catch (erro) {
    if (!(erro instanceof coleta.ErroSemColetaAnterior)) throw erro;

    return response.status(409).json({ erro: erro.message });
  }

  if (resultado === null) {
    return response.status(404).json({ erro: "Coleta não encontrada." });
  }

  response.status(200).json(resultado);
}

export default cron;
