const pncp = require("../../infra/pncp.js");

const URL_CONSULTA = "https://www.pncp.gov.br/api/consulta/v1";
const URL_CONTRATACOES = "https://www.pncp.gov.br/api/pncp/v1";

function interpretarUrlDoPncp(urlTexto) {
  const url = new URL(urlTexto);
  const { pathname, searchParams } = url;

  if (urlTexto.startsWith(`${URL_CONSULTA}/contratacoes/proposta`)) {
    return {
      rota: "propostasAbertas",
      parametros: {
        dataFinal: searchParams.get("dataFinal"),
        pagina: Number(searchParams.get("pagina")),
        tamanhoPagina: Number(searchParams.get("tamanhoPagina")),
        url: urlTexto,
      },
    };
  }

  if (urlTexto.startsWith(`${URL_CONSULTA}/contratacoes/atualizacao`)) {
    return {
      rota: "atualizadas",
      parametros: {
        dataInicial: searchParams.get("dataInicial"),
        dataFinal: searchParams.get("dataFinal"),
        modalidade: Number(searchParams.get("codigoModalidadeContratacao")),
        pagina: Number(searchParams.get("pagina")),
        tamanhoPagina: Number(searchParams.get("tamanhoPagina")),
        url: urlTexto,
      },
    };
  }

  const compra = pathname.match(
    /^\/api\/consulta\/v1\/orgaos\/([^/]+)\/compras\/(\d+)\/(\d+)$/,
  );

  if (compra) {
    return {
      rota: "compra",
      parametros: {
        cnpj: compra[1],
        ano: Number(compra[2]),
        sequencial: Number(compra[3]),
        url: urlTexto,
      },
    };
  }

  if (urlTexto.startsWith(`${URL_CONSULTA}/contratos/atualizacao`)) {
    return {
      rota: "contratosAtualizados",
      parametros: {
        dataInicial: searchParams.get("dataInicial"),
        dataFinal: searchParams.get("dataFinal"),
        pagina: Number(searchParams.get("pagina")),
        tamanhoPagina: Number(searchParams.get("tamanhoPagina")),
        url: urlTexto,
      },
    };
  }

  if (urlTexto.startsWith(`${URL_CONSULTA}/atas/atualizacao`)) {
    return {
      rota: "atasAtualizadas",
      parametros: {
        dataInicial: searchParams.get("dataInicial"),
        dataFinal: searchParams.get("dataFinal"),
        pagina: Number(searchParams.get("pagina")),
        tamanhoPagina: Number(searchParams.get("tamanhoPagina")),
        url: urlTexto,
      },
    };
  }

  if (urlTexto.startsWith(`${URL_CONSULTA}/contratos`)) {
    return {
      rota: "contratosDoOrgao",
      parametros: {
        cnpj: searchParams.get("cnpjOrgao"),
        dataInicial: searchParams.get("dataInicial"),
        dataFinal: searchParams.get("dataFinal"),
        pagina: Number(searchParams.get("pagina")),
        tamanhoPagina: Number(searchParams.get("tamanhoPagina")),
        url: urlTexto,
      },
    };
  }

  const resultados = pathname.match(
    /^\/api\/pncp\/v1\/orgaos\/([^/]+)\/compras\/(\d+)\/(\d+)\/itens\/(\d+)\/resultados$/,
  );

  if (resultados) {
    const [, cnpj, ano, sequencial, numeroItem] = resultados;

    return {
      rota: "resultadosDoItem",
      parametros: {
        cnpj,
        ano: Number(ano),
        sequencial: Number(sequencial),
        numeroItem: Number(numeroItem),
        url: urlTexto,
      },
    };
  }

  const detalhe = pathname.match(
    /^\/api\/pncp\/v1\/orgaos\/([^/]+)\/compras\/(\d+)\/(\d+)\/(itens|arquivos|atas)$/,
  );

  if (detalhe) {
    const [, cnpj, ano, sequencial, tipo] = detalhe;
    const rota = tipo === "atas" ? "atasDaCompra" : tipo;
    const parametros = {
      cnpj,
      ano: Number(ano),
      sequencial: Number(sequencial),
      url: urlTexto,
    };

    if (tipo !== "atas") {
      parametros.pagina = Number(searchParams.get("pagina"));
      parametros.tamanhoPagina = Number(searchParams.get("tamanhoPagina"));
    }

    return { rota, parametros };
  }

  throw new Error(`URL inesperada do PNCP no teste: ${urlTexto}`);
}

function paraRespostaHttp(valor, rota) {
  if (valor && typeof valor === "object" && typeof valor.status === "number") {
    return {
      ok: valor.status >= 200 && valor.status < 300,
      status: valor.status,
      headers: valor.headers,
      json: async () => valor.body,
    };
  }

  if (valor === null && rota === "compra") {
    return { ok: false, status: 404 };
  }

  return {
    ok: true,
    status: 200,
    json: async () => valor,
  };
}

// Simula o PNCP diretamente na fronteira do `fetch` global, sem pular
// infra/pncp.js. URLs que não são do PNCP (como o servidor de teste local)
// passam direto para o fetch real.
function simularFetchDoPncp(rotas = {}) {
  if (jest.isMockFunction(globalThis.fetch)) {
    globalThis.fetch.mockRestore();
  }

  const fetchOriginal = globalThis.fetch;
  const chamadas = [];
  const porRota = {
    propostasAbertas: [],
    atualizadas: [],
    compra: [],
    contratosAtualizados: [],
    atasAtualizadas: [],
    contratosDoOrgao: [],
    itens: [],
    arquivos: [],
    atasDaCompra: [],
    resultadosDoItem: [],
  };

  const spy = jest
    .spyOn(global, "fetch")
    .mockImplementation(async (url, opcoes) => {
      const urlTexto = String(url);

      if (!urlTexto.startsWith("https://www.pncp.gov.br/")) {
        return fetchOriginal(url, opcoes);
      }

      const { rota, parametros } = interpretarUrlDoPncp(urlTexto);

      chamadas.push({ rota, parametros, opcoes });
      porRota[rota].push(parametros);

      const manipulador = rotas[rota];

      if (manipulador === undefined) {
        if (
          rota === "itens" ||
          rota === "arquivos" ||
          rota === "atasDaCompra"
        ) {
          return paraRespostaHttp([], rota);
        }

        if (rota === "compra") {
          return paraRespostaHttp(null, rota);
        }

        // Item sem resultado: o PNCP responde 204, sem corpo.
        if (rota === "resultadosDoItem") {
          return paraRespostaHttp({ status: 204 }, rota);
        }

        throw new Error(
          `Rota do PNCP não simulada no teste: ${rota} (${urlTexto})`,
        );
      }

      const valor =
        typeof manipulador === "function"
          ? await manipulador(parametros, opcoes)
          : manipulador;

      return paraRespostaHttp(valor, rota);
    });

  return { fetch: spy, chamadas, porRota };
}

// Injeta relógio e espera determinísticos no cliente real do PNCP criado
// dentro das rotas HTTP (como /api/v1/cron), exercitando toda a lógica de
// repetição, 429 e ritmo sem esperar tempo real.
function injetarRelogioDoPncp({ agoraInicial = 10_000, pausaMs = 0 } = {}) {
  let instante = agoraInicial;
  const esperas = [];
  const criarOriginal = pncp.criarCliente;

  jest.spyOn(pncp, "criarCliente").mockImplementation((opcoes = {}) =>
    criarOriginal({
      pausaMs,
      ...opcoes,
      agora: opcoes.agora ?? (() => instante),
      esperar:
        opcoes.esperar ??
        (async (ms) => {
          esperas.push(ms);
          instante += ms;
        }),
    }),
  );

  return {
    agora: () => instante,
    avancar: (ms) => {
      instante += ms;
    },
    esperas,
  };
}

exports.simularFetchDoPncp = simularFetchDoPncp;
exports.injetarRelogioDoPncp = injetarRelogioDoPncp;
