import { timingSafeEqual } from "node:crypto";
import coleta from "models/coleta.js";
import conferenciaNaOrigem from "models/conferencia-na-origem.js";
import atosDaCompra from "models/atos-da-compra.js";
import avisos from "models/avisos.js";
import monitoramento from "models/monitoramento.js";
import perfisDoNavegador from "models/perfis-do-navegador.js";
import resultadoNoPncp from "models/resultado-no-pncp.js";
import sessaoPublica from "models/sessao-publica.js";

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

// O máximo por chamada: com a pausa entre páginas/itens, 1000 já estoura o
// tempo seguro de uma requisição.
const LIMITE_MAXIMO = 1000;
const HORAS_MAXIMO = 168;
const MODO_PADRAO = "completa";

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMATO_DE_TOKEN = /^[A-Za-z0-9_-]+$/;
const TIPOS_DE_ATOS = ["contratos", "atas"];

function chavesExatas(objeto, esperadas) {
  const chaves = Object.keys(objeto);

  return (
    chaves.length === esperadas.length &&
    esperadas.every((chave) => Object.hasOwn(objeto, chave))
  );
}

function inteiroPositivo(valor) {
  return Number.isInteger(valor) && valor >= 1;
}

function inteiroNoIntervalo(valor, minimo, maximo) {
  return Number.isInteger(valor) && valor >= minimo && valor <= maximo;
}

function validarProximoDaCompleta(dados) {
  if (
    !chavesExatas(dados, ["modo", "coletaId", "pagina"]) ||
    typeof dados.coletaId !== "string" ||
    !FORMATO_DE_UUID.test(dados.coletaId) ||
    !inteiroPositivo(dados.pagina)
  ) {
    return null;
  }

  return { coletaId: dados.coletaId, pagina: dados.pagina };
}

function validarProximoDaIncremental(dados) {
  if (
    !chavesExatas(dados, ["modo", "coletaId", "modalidade", "pagina"]) ||
    typeof dados.coletaId !== "string" ||
    !FORMATO_DE_UUID.test(dados.coletaId) ||
    !coleta.MODALIDADES.includes(dados.modalidade) ||
    !inteiroPositivo(dados.pagina)
  ) {
    return null;
  }

  return {
    coletaId: dados.coletaId,
    modalidade: dados.modalidade,
    pagina: dados.pagina,
  };
}

function validarProximoDeAtos(dados) {
  if (
    !chavesExatas(dados, ["modo", "coletaId", "tipo", "pagina"]) ||
    typeof dados.coletaId !== "string" ||
    !FORMATO_DE_UUID.test(dados.coletaId) ||
    !TIPOS_DE_ATOS.includes(dados.tipo) ||
    !inteiroPositivo(dados.pagina)
  ) {
    return null;
  }

  return {
    coletaId: dados.coletaId,
    tipo: dados.tipo,
    pagina: dados.pagina,
  };
}

function validarProximoDeFila(dados) {
  if (!chavesExatas(dados, ["modo", "continuar"]) || dados.continuar !== true) {
    return null;
  }

  return { continuar: true };
}

function validarProximoDeRevalidacao(dados) {
  if (dados.horas === undefined) return validarProximoDeFila(dados);

  if (
    !chavesExatas(dados, ["modo", "continuar", "horas"]) ||
    dados.continuar !== true ||
    !inteiroNoIntervalo(dados.horas, 1, HORAS_MAXIMO)
  ) {
    return null;
  }

  return { continuar: true, horas: dados.horas };
}

// Todos os modos da coleta horária seguem o mesmo contrato de lote uniforme:
// aceitam `limite` e `proximo` (cursor opaco) e devolvem `proximo` + `restantes`
// junto às contagens do lote. Novos modos (ex.: "detalhes") entram aqui.
const MODOS = {
  // Percorre todas as páginas de propostas abertas do PNCP.
  completa: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDaCompleta,
    executar: (opcoes) => coleta.executar({ modo: "completa", ...opcoes }),
  },
  // Percorre o que o PNCP atualizou desde a última coleta íntegra, por modalidade.
  incremental: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDaIncremental,
    executar: (opcoes) => coleta.executar({ modo: "incremental", ...opcoes }),
  },
  // Onda 2: hidrata itens (e arquivos prioritários ou do Compras.gov.br) em lotes.
  detalhes: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => coleta.hidratarDetalhesPendentes(opcoes),
  },
  // Contratos e atas atualizados no PNCP desde a última coleta terminada.
  atos: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeAtos,
    executar: (opcoes) => atosDaCompra.coletarAtualizados(opcoes),
  },
  // Contratos e atas antigos de órgãos com edital aberto no feed, uma vez por órgão.
  "atos-antigos": {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => atosDaCompra.carregarOrgaos(opcoes),
  },
  // O resultado de cada item dos editais que estão no Funil de alguma
  // empresa: move o Funil para Resultado e gera os avisos.
  resultados: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => resultadoNoPncp.conferir(opcoes),
  },
  // Lê a sessão pública no Compras.gov.br, logado como cada empresa com a
  // Sessão na plataforma pronta: move o Funil para Disputa e Habilitação,
  // guarda o chat e avisa a convocação e a janela de recurso (issue #70).
  // Roda a cada 5 minutos (.github/workflows/sessao-publica.yaml).
  "sessao-publica": {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => sessaoPublica.acompanhar(opcoes),
  },
  // Manda por e-mail os avisos que ainda não foram (sem o provedor
  // configurado, não faz nada).
  avisos: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: async (opcoes) => ({
      emails: await avisos.enviarEmails(opcoes),
      whatsapps: await avisos.enviarWhatsApps(),
    }),
  },
  // Apaga no provedor do navegador os perfis das Sessões na plataforma
  // revogadas que o provedor recusou na hora (sem navegador, não faz nada).
  perfis: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => perfisDoNavegador.apagarRevogados(opcoes),
  },
  // Confere a fase dos editais nas plataformas de origem integradas.
  origem: {
    parametros: ["modo", "limite", "proximo"],
    validarProximo: validarProximoDeFila,
    executar: (opcoes) => conferenciaNaOrigem.conferir(opcoes),
  },
  // Consulta direta no PNCP dos editais abertos sem conferência recente ou sumidos.
  revalidacao: {
    parametros: ["modo", "limite", "proximo", "horas"],
    validarProximo: validarProximoDeRevalidacao,
    executar: (opcoes) => coleta.revalidarEstoque(opcoes),
  },
  // Encerramento explícito da rodada horária: mede e grava o retrato de
  // qualidade na coleta da execução (ou na última concluída) após a origem.
  qualidade: {
    parametros: ["modo", "limite", "proximo", "coletaId"],
    validarProximo: () => null,
    executar: (opcoes) => monitoramento.registrarNaColeta(opcoes),
  },
};

const NOMES_DOS_MODOS = Object.keys(MODOS);

function codificarProximo(modo, dados) {
  return Buffer.from(JSON.stringify({ modo, ...dados }), "utf8").toString(
    "base64url",
  );
}

function decodificarProximo(valor, modo, validarProximo) {
  if (typeof valor !== "string" || !FORMATO_DE_TOKEN.test(valor)) return null;

  let dados;

  try {
    dados = JSON.parse(Buffer.from(valor, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!dados || typeof dados !== "object" || Array.isArray(dados)) return null;
  if (dados.modo !== modo) return null;

  return validarProximo(dados);
}

function lerInteiroDaQuery(valor, { nome, maximo }) {
  if (valor === undefined) return { valor: undefined };

  if (
    typeof valor !== "string" ||
    !/^[1-9]\d*$/.test(valor) ||
    Number(valor) > maximo
  ) {
    return {
      erro: `${nome} deve ser um número inteiro de 1 a ${maximo}.`,
    };
  }

  return { valor: Number(valor) };
}

function lerParametros(query = {}) {
  const modo = query.modo === undefined ? MODO_PADRAO : query.modo;

  if (typeof modo !== "string" || !Object.hasOwn(MODOS, modo)) {
    return {
      erro: `modo deve ser ${NOMES_DOS_MODOS.slice(0, -1).join(", ")} ou ${NOMES_DOS_MODOS.at(-1)}.`,
    };
  }

  const definicao = MODOS[modo];

  for (const [chave, valor] of Object.entries(query)) {
    if (valor === undefined) continue;

    if (!definicao.parametros.includes(chave)) {
      if (chave === "horas") {
        return { erro: "horas só é aceito no modo revalidacao." };
      }

      if (chave === "coletaId") {
        return { erro: "coletaId só é aceito no modo qualidade." };
      }

      return { erro: `Parâmetro não suportado: ${chave}.` };
    }
  }

  const opcoes = {};

  const limite = lerInteiroDaQuery(query.limite, {
    nome: "limite",
    maximo: LIMITE_MAXIMO,
  });

  if (limite.erro) return { erro: limite.erro };
  if (limite.valor !== undefined) opcoes.limite = limite.valor;

  if (query.horas !== undefined) {
    const horas = lerInteiroDaQuery(query.horas, {
      nome: "horas",
      maximo: HORAS_MAXIMO,
    });

    if (horas.erro) return { erro: horas.erro };
    opcoes.horas = horas.valor;
  }

  if (query.coletaId !== undefined) {
    if (
      typeof query.coletaId !== "string" ||
      !FORMATO_DE_UUID.test(query.coletaId)
    ) {
      return { erro: "coletaId deve ser um UUID válido." };
    }

    opcoes.coletaId = query.coletaId;
  }

  if (query.proximo !== undefined) {
    const proximo = decodificarProximo(
      query.proximo,
      modo,
      definicao.validarProximo,
    );

    if (proximo === null) return { erro: "proximo inválido." };
    opcoes.proximo = proximo;
  }

  return { modo, definicao, opcoes };
}

async function cron(request, response) {
  if (!estaAutorizado(request)) {
    return response.status(401).json({ erro: "Não autorizado." });
  }

  if (!["GET", "POST"].includes(request.method)) {
    response.setHeader("Allow", "GET, POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const entrada = lerParametros(request.query);

  if (entrada.erro) {
    return response.status(400).json({ erro: entrada.erro });
  }

  const { modo, definicao, opcoes } = entrada;
  let resultado;

  try {
    resultado = await definicao.executar(opcoes);
  } catch (erro) {
    if (!(erro instanceof coleta.ErroSemColetaAnterior)) throw erro;

    return response.status(409).json({ erro: erro.message });
  }

  if (resultado === null) {
    return response.status(404).json({ erro: "Coleta não encontrada." });
  }

  const proximo =
    resultado.proximo === null || resultado.proximo === undefined
      ? null
      : codificarProximo(modo, resultado.proximo);

  return response.status(200).json({
    modo,
    ...resultado,
    proximo,
    restantes: resultado.restantes ?? null,
  });
}

export default cron;
