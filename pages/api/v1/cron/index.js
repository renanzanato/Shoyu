import { timingSafeEqual } from "node:crypto";
import coleta from "models/coleta.js";
import conferenciaNaOrigem from "models/conferencia-na-origem.js";
import atosDaCompra from "models/atos-da-compra.js";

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

const MODOS = [
  "completa",
  "incremental",
  "atos",
  "atos-antigos",
  "origem",
  "revalidacao",
];

// O máximo por chamada: com a pausa de 1 segundo entre as páginas, 1000
// já passam de 15 minutos.
const LIMITE_MAXIMO = 1000;

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// O número inteiro de 1 a LIMITE_MAXIMO do parâmetro `nome`, undefined se
// não veio, ou null se veio inválido.
function limiteDa(request, nome) {
  const valor = request.query[nome];

  if (valor === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(valor) || Number(valor) > LIMITE_MAXIMO) return null;

  return Number(valor);
}

function limiteInvalido(response, nome) {
  return response.status(400).json({
    erro: `${nome} deve ser um número inteiro de 1 a ${LIMITE_MAXIMO}.`,
  });
}

function horasDa(request) {
  const valor = request.query.horas;

  if (valor === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(valor) || Number(valor) > 168) return null;

  return Number(valor);
}

function horasInvalidas(response) {
  return response.status(400).json({
    erro: "horas deve ser um número inteiro de 1 a 168.",
  });
}

// "origem": confere a fase dos editais nas plataformas de origem
// (models/conferencia-na-origem.js), até `limite` páginas. Devolve quantos
// faltam, para quem chama repetir.
async function revalidarEstoque(request, response) {
  const limite = limiteDa(request, "limite");

  if (limite === null) return limiteInvalido(response, "limite");

  const horas = horasDa(request);

  if (horas === null) return horasInvalidas(response);

  const opcoes = {};

  if (limite !== undefined) opcoes.limite = limite;
  if (horas !== undefined) opcoes.horas = horas;

  const resultado = await coleta.revalidarEstoque(opcoes);

  return response.status(200).json(resultado);
}

async function conferirNaOrigem(request, response) {
  const limite = limiteDa(request, "limite");

  if (limite === null) return limiteInvalido(response, "limite");

  const resultado = await conferenciaNaOrigem.conferir(
    limite === undefined ? {} : { limite },
  );

  return response.status(200).json({ modo: "origem", ...resultado });
}

// "atos": os contratos e atas que o PNCP atualizou desde a última coleta
// terminada (models/atos-da-compra.js), em lotes de `limiteDePaginas`.
// Devolve `proxima` (onde continuar, com o coletaId) ou null.
async function coletarAtos(request, response) {
  const limiteDePaginas = limiteDa(request, "limiteDePaginas");
  const { coletaId } = request.query;
  const opcoes = {};

  if (limiteDePaginas === null) {
    return limiteInvalido(response, "limiteDePaginas");
  }

  if (limiteDePaginas !== undefined) opcoes.limiteDePaginas = limiteDePaginas;

  if (coletaId !== undefined) {
    if (!FORMATO_DE_UUID.test(coletaId)) {
      return response.status(400).json({ erro: "coletaId inválido." });
    }

    opcoes.coletaId = coletaId;
  }

  const resultado = await atosDaCompra.coletarAtualizados(opcoes);

  if (resultado === null) {
    return response.status(404).json({ erro: "Coleta não encontrada." });
  }

  return response.status(200).json({ modo: "atos", ...resultado });
}

// "atos-antigos": os contratos e atas antigos de até `limite` órgãos com
// edital aberto no feed, uma vez por órgão. Devolve quantos faltam.
async function carregarAtosAntigos(request, response) {
  const limite = limiteDa(request, "limite");

  if (limite === null) return limiteInvalido(response, "limite");

  const resultado = await atosDaCompra.carregarOrgaos(
    limite === undefined ? {} : { limite },
  );

  return response.status(200).json({ modo: "atos-antigos", ...resultado });
}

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
  // só o que o PNCP atualizou desde a última coleta; "atos" e
  // "atos-antigos", os contratos e atas das compras; "origem" confere as
  // plataformas de origem.
  if (modo !== undefined) {
    if (!MODOS.includes(modo)) {
      return response.status(400).json({
        erro: `modo deve ser ${MODOS.slice(0, -1).join(", ")} ou ${MODOS.at(-1)}.`,
      });
    }

    if (modo === "origem") return conferirNaOrigem(request, response);
    if (modo === "revalidacao") return revalidarEstoque(request, response);
    if (modo === "atos") return coletarAtos(request, response);
    if (modo === "atos-antigos") return carregarAtosAntigos(request, response);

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
