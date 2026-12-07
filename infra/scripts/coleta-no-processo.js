// Roda a coleta sem servidor: carrega o handler do cron (pages/api/v1/cron)
// neste processo e entrega a agendar-coletas.js e disparar-coleta.js um
// fetch que chama o handler direto, gravando no banco do ambiente
// (POSTGRES_*). É o que o workflow do GitHub roda
// (.github/workflows/coleta.yaml): na Vercel, cada chamada ao cron é cortada
// em 300 segundos e a coleta não cabe.
//
// Uso:
//   node infra/scripts/coleta-no-processo.js rodada          (a rodada desta hora)
//   node infra/scripts/coleta-no-processo.js modo <modo>     (um modo, como disparar-coleta.js)
//   node infra/scripts/coleta-no-processo.js qualidade       (os alertas, como conferir-qualidade.js)
//
// Variáveis opcionais: PAGINAS_POR_CHAMADA e LIMITE_DE_CHAMADAS, as mesmas
// de disparar-coleta.js.

const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { pathToFileURL } = require("node:url");

const RAIZ = path.join(__dirname, "..", "..");
// Os imports a partir da raiz que o Next resolve pelo jsconfig.json.
const PASTAS_DA_RAIZ = /^(models|infra|pages)\//;
// Um endereço qualquer: o fetch daqui só olha o caminho e a query.
const BASE = "http://coleta.local";

// O Next resolve os imports a partir da raiz (models/, infra/) pelo
// jsconfig.json; o Node puro, não. Devolve a URL do arquivo na raiz, ou
// null para o Node resolver.
function resolverNoRepositorio(especificador) {
  if (!PASTAS_DA_RAIZ.test(especificador)) return null;

  return pathToFileURL(path.join(RAIZ, especificador)).href;
}

function ligarResolucaoDaRaiz() {
  require("node:module").registerHooks({
    resolve(especificador, contexto, proximo) {
      const url = resolverNoRepositorio(especificador);

      return proximo(url ?? especificador, contexto);
    },
  });
}

// Um fetch que, em vez de ir à rede, chama o handler da rota (no formato de
// pages/api do Next) e devolve o que o agendador usa da resposta: ok, status
// e json().
function fetchNoProcesso(handlers) {
  return async (url, opcoes = {}) => {
    const destino = new URL(url);
    const handler = handlers[destino.pathname];
    const resultado = { status: 200, corpo: null };

    const response = {
      setHeader: () => response,
      status(codigo) {
        resultado.status = codigo;
        return response;
      },
      json(corpo) {
        resultado.corpo = JSON.parse(JSON.stringify(corpo));
        return response;
      },
      end: () => response,
    };

    if (!handler) {
      response.status(404).json({ erro: "Rota não encontrada." });
    } else {
      const headers = Object.fromEntries(
        Object.entries(opcoes.headers ?? {}).map(([nome, valor]) => [
          nome.toLowerCase(),
          valor,
        ]),
      );

      try {
        await handler(
          {
            method: opcoes.method ?? "GET",
            headers,
            query: Object.fromEntries(destino.searchParams),
          },
          response,
        );
      } catch (erro) {
        // Como o Next faria: 500, e o agendador tenta de novo.
        console.error(erro);
        response.status(500).json({ erro: "Erro interno." });
      }
    }

    return {
      ok: resultado.status >= 200 && resultado.status < 300,
      status: resultado.status,
      json: async () => resultado.corpo,
    };
  };
}

async function carregarRotas() {
  const rota = async (arquivo) =>
    (await import(pathToFileURL(path.join(RAIZ, arquivo)).href)).default;

  return {
    "/api/v1/cron": await rota("pages/api/v1/cron/index.js"),
    "/api/v1/status": await rota("pages/api/v1/status/index.js"),
  };
}

// Minutos em INTERCALAR_A_CADA_MINUTOS. Sem a variável, o agendador usa o
// padrão dele (60). "0" desliga: a sessão pública não pode puxar uma
// incremental do PNCP no meio da leitura.
function milissegundosDeIntercalacao(env = process.env) {
  if (env.INTERCALAR_A_CADA_MINUTOS === undefined) return undefined;

  const minutos = Number(env.INTERCALAR_A_CADA_MINUTOS);

  if (!Number.isFinite(minutos) || minutos < 0) return 0;

  return minutos * 60 * 1000;
}

async function principal([comando, modo]) {
  ligarResolucaoDaRaiz();

  const { dispararColeta } = require("./disparar-coleta.js");
  const { rodadaDaHora } = require("./agendar-coletas.js");
  const {
    buscarStatusDe,
    conferirAlertas,
  } = require("./conferir-qualidade.js");

  // O handler do cron exige o segredo; aqui ele não sai deste processo.
  process.env.CRON_SECRET ||= randomBytes(32).toString("hex");

  const buscar = fetchNoProcesso(await carregarRotas());
  const avisar = (texto) =>
    console.log(`[${new Date().toISOString()}] ${texto}`);
  const intercalacao = milissegundosDeIntercalacao();
  const disparar = (modoDoLote, opcoes = {}) =>
    dispararColeta({
      url: `${BASE}/api/v1/cron`,
      segredo: process.env.CRON_SECRET,
      modo: modoDoLote,
      paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
      limiteDeChamadas: Number(process.env.LIMITE_DE_CHAMADAS || 1000),
      fetch: buscar,
      avisar,
      ...(intercalacao === undefined ? {} : { intercalarCadaMs: intercalacao }),
      ...opcoes,
    });

  if (comando === "rodada") return rodadaDaHora({ disparar, avisar });

  if (comando === "modo" && modo) {
    avisar(`Modo ${modo} começou.`);
    avisar(`Modo ${modo} terminou: ${JSON.stringify(await disparar(modo))}`);
    return true;
  }

  if (comando === "qualidade") {
    return conferirAlertas({
      buscarStatus: () => buscarStatusDe(`${BASE}/api/v1/status`, buscar),
      avisar,
    });
  }

  throw new Error(
    "Use: coleta-no-processo.js rodada | modo <modo> | qualidade",
  );
}

exports.fetchNoProcesso = fetchNoProcesso;
exports.milissegundosDeIntercalacao = milissegundosDeIntercalacao;
exports.resolverNoRepositorio = resolverNoRepositorio;

if (require.main === module) {
  principal(process.argv.slice(2))
    .then((ok) => process.exit(ok ? 0 : 1))
    .catch((erro) => {
      console.error(erro);
      process.exit(1);
    });
}
