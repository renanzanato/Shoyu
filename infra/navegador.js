const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

// O navegador com que o Shoyu entra no Compras.gov.br (issue #96, ADR
// 0003). Cada empresa tem um perfil próprio e isolado: os cookies e o
// "dispositivo confiável" do gov.br ficam nele, entre um uso e outro.
//
// NAVEGADOR_PROVEDOR escolhe onde o navegador roda:
// - browserbase: na nuvem (https://docs.browserbase.com), com
//   BROWSERBASE_API_KEY e, se a chave servir a mais de um projeto,
//   BROWSERBASE_PROJECT_ID. O perfil é um Context do Browserbase. A sessão
//   fica viva entre uma requisição e outra (keepAlive, plano pago) enquanto
//   o login espera a aprovação no celular.
// - local: um Chromium nesta máquina, com o perfil numa pasta
//   (NAVEGADOR_PERFIS_DIR, ou a pasta temporária). Só para o
//   desenvolvimento e os testes: em produção, não abre.
// Sem NAVEGADOR_PROVEDOR, não há navegador (configurado() é false).
//
// O Shoyu nunca contorna captcha (ADR 0003): no Browserbase, o resolvedor
// automático fica desligado. A gravação e o log da sessão também, porque
// a senha passa por este navegador.
//
// Nenhuma mensagem de erro daqui leva o endereço do navegador: ele dá o
// controle de um navegador logado.

const API_DO_BROWSERBASE = "https://api.browserbase.com/v1";
const TEMPO_MAXIMO_MS = 20_000;
// Quanto o navegador fica ligado sem ninguém chamar: dá tempo de a pessoa
// aprovar no celular, e o Browserbase não cobra uma tarde inteira.
const SEGUNDOS_LIGADO = 600;

class ErroDoNavegador extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDoNavegador";
  }
}

// O playwright-core só é carregado quando o navegador vai ser usado de
// verdade (conectar ou abrir o Chromium local). Carregá-lo no topo do
// módulo quebra qualquer rota do servidor que importe este arquivo —
// inclusive /app, que só precisa saber se o navegador está configurado —
// quando o pacote não vem completo na função serverless da Vercel
// (o browsers.json do playwright-core não é incluído no bundle e o
// require falha na avaliação do módulo, antes de qualquer lógica da rota).
let chromiumCarregado;

function chromium() {
  if (!chromiumCarregado) {
    try {
      chromiumCarregado = require("playwright-core").chromium;
    } catch (erro) {
      throw new ErroDoNavegador(
        `Não deu para carregar o navegador (${erro.message}).`,
      );
    }
  }

  return chromiumCarregado;
}

function provedor() {
  return process.env.NAVEGADOR_PROVEDOR || null;
}

function configurado() {
  if (provedor() === "browserbase") {
    return Boolean(process.env.BROWSERBASE_API_KEY);
  }

  return provedor() === "local" && process.env.NODE_ENV !== "production";
}

function exigirConfiguracao() {
  if (!configurado()) {
    throw new ErroDoNavegador(
      "O navegador não está configurado: NAVEGADOR_PROVEDOR (browserbase com BROWSERBASE_API_KEY, ou local fora de produção).",
    );
  }
}

// --- Browserbase -----------------------------------------------------------

async function browserbase(caminho, { metodo = "GET", corpo } = {}) {
  let resposta;

  try {
    resposta = await globalThis.fetch(`${API_DO_BROWSERBASE}${caminho}`, {
      method: metodo,
      headers: {
        "x-bb-api-key": process.env.BROWSERBASE_API_KEY,
        "content-type": "application/json",
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
    });
  } catch (erro) {
    throw new ErroDoNavegador(
      `O Browserbase não respondeu (${metodo} ${caminho.split("/")[1]}): ${erro.name}.`,
    );
  }

  if (!resposta.ok) {
    const erro = new ErroDoNavegador(
      `O Browserbase respondeu ${resposta.status} (${metodo} ${caminho.split("/")[1]}).`,
    );
    erro.status = resposta.status;
    throw erro;
  }

  return resposta.status === 204 ? null : resposta.json();
}

function comProjeto(corpo) {
  const projeto = process.env.BROWSERBASE_PROJECT_ID;

  return projeto ? { projectId: projeto, ...corpo } : corpo;
}

const BROWSERBASE = {
  async criarPerfil() {
    const { id } = await browserbase("/contexts", {
      metodo: "POST",
      corpo: comProjeto({}),
    });

    return id;
  },

  async abrir(perfilId) {
    const sessao = await browserbase("/sessions", {
      metodo: "POST",
      corpo: comProjeto({
        keepAlive: true,
        timeout: SEGUNDOS_LIGADO,
        browserSettings: {
          context: { id: perfilId, persist: true },
          solveCaptchas: false,
          recordSession: false,
          logSession: false,
        },
      }),
    });

    return { id: sessao.id, endereco: sessao.connectUrl };
  },

  async conectar({ endereco }) {
    let navegador;

    try {
      navegador = await chromium().connectOverCDP(endereco, {
        timeout: TEMPO_MAXIMO_MS,
      });
    } catch (erro) {
      throw new ErroDoNavegador(
        `Não deu para conectar no navegador do Browserbase: ${erro.name}.`,
      );
    }

    const contexto = navegador.contexts()[0];
    const pagina = contexto.pages()[0] ?? (await contexto.newPage());

    // Só solta a conexão: com keepAlive, o navegador continua ligado.
    return { pagina, desconectar: () => navegador.close() };
  },

  // Desliga o navegador: com persist, o perfil é salvo nessa hora.
  async encerrar(navegadorId) {
    try {
      await browserbase(`/sessions/${navegadorId}`, {
        metodo: "POST",
        corpo: comProjeto({ status: "REQUEST_RELEASE" }),
      });
    } catch (erro) {
      // Já desligado (tempo esgotado ou encerrado antes): nada a fazer.
      if (erro.status !== 404 && erro.status !== 409) throw erro;
    }
  },

  // A tela ao vivo (Live View): a pessoa vê e mexe no navegador do Shoyu
  // pelo painel, num iframe. O endereço dá o controle do navegador logado:
  // só vai para quem entregou a credencial, nunca para o banco.
  async telaAoVivo(navegadorId) {
    const depuracao = await browserbase(`/sessions/${navegadorId}/debug`);
    const endereco =
      depuracao.pages?.[0]?.debuggerFullscreenUrl ??
      depuracao.debuggerFullscreenUrl;

    if (!endereco) return null;

    const url = new URL(endereco);
    url.searchParams.set("navbar", "false");

    return url.href;
  },

  async apagarPerfil(perfilId) {
    try {
      await browserbase(`/contexts/${perfilId}`, { metodo: "DELETE" });
    } catch (erro) {
      if (erro.status !== 404) throw erro;
    }
  },
};

// --- Local (desenvolvimento e testes) --------------------------------------

// Os navegadores ligados deste processo, pelo id.
const ligados = new Map();

function pastaDosPerfis() {
  return (
    process.env.NAVEGADOR_PERFIS_DIR ||
    path.join(os.tmpdir(), "shoyu-perfis-do-navegador")
  );
}

function pastaDoPerfil(perfilId) {
  if (!/^[0-9a-f-]{36}$/.test(perfilId)) {
    throw new ErroDoNavegador("Perfil local com id inválido.");
  }

  return path.join(pastaDosPerfis(), perfilId);
}

// Nos testes (SHOYU_MODO_DE_TESTE), o navegador só fala com esta máquina,
// onde sobem o gov.br e o Compras.gov.br simulados
// (tests/integration/plataforma-simulada.js). Qualquer outro endereço,
// tela ou recurso, é barrado antes de sair (issue #79).
const DESTA_MAQUINA = new Set(["127.0.0.1", "localhost", "[::1]"]);

function modoDeTeste() {
  return process.env.SHOYU_MODO_DE_TESTE === "1";
}

async function soDestaMaquina(contexto) {
  await contexto.route(
    (url) => !DESTA_MAQUINA.has(url.hostname),
    (rota) => rota.abort("blockedbyclient"),
  );
}

const LOCAL = {
  async criarPerfil() {
    const perfilId = crypto.randomUUID();
    await fs.mkdir(pastaDoPerfil(perfilId), { recursive: true });

    return perfilId;
  },

  async abrir(perfilId) {
    const contexto = await chromium().launchPersistentContext(
      pastaDoPerfil(perfilId),
      { headless: true },
    );
    if (modoDeTeste()) await soDestaMaquina(contexto);
    const id = crypto.randomUUID();
    ligados.set(id, contexto);

    return { id, endereco: id };
  },

  async conectar({ id }) {
    const contexto = ligados.get(id);

    if (!contexto) {
      throw new ErroDoNavegador("O navegador local não está mais ligado.");
    }

    const pagina = contexto.pages()[0] ?? (await contexto.newPage());

    return { pagina, desconectar: async () => {} };
  },

  async encerrar(navegadorId) {
    const contexto = ligados.get(navegadorId);
    ligados.delete(navegadorId);
    await contexto?.close();
  },

  async apagarPerfil(perfilId) {
    await fs.rm(pastaDoPerfil(perfilId), { recursive: true, force: true });
  },

  // O Chromium local não tem tela ao vivo.
  async telaAoVivo() {
    return null;
  },
};

function implementacao() {
  exigirConfiguracao();

  return provedor() === "browserbase" ? BROWSERBASE : LOCAL;
}

// Cria um perfil novo e vazio. Devolve o id dele.
async function criarPerfil() {
  return implementacao().criarPerfil();
}

// Liga um navegador com o perfil. Devolve { id, endereco }; o endereço dá o
// controle do navegador e só se guarda cifrado.
async function abrir(perfilId) {
  return implementacao().abrir(perfilId);
}

// Conecta no navegador ligado. Devolve { pagina, desconectar }: desconectar
// só solta a conexão, o navegador continua ligado.
async function conectar(ligado) {
  return implementacao().conectar(ligado);
}

// Desliga o navegador e salva o perfil. Já desligado não é erro.
async function encerrar(navegadorId) {
  return implementacao().encerrar(navegadorId);
}

// Apaga o perfil de vez: cookies, dispositivo confiável e tudo mais. Já
// apagado não é erro.
async function apagarPerfil(perfilId) {
  return implementacao().apagarPerfil(perfilId);
}

// O endereço da tela ao vivo do navegador ligado, para a pessoa resolver o
// que o Shoyu não resolve (captcha, código). null onde não existe (local).
async function telaAoVivo(navegadorId) {
  return implementacao().telaAoVivo(navegadorId);
}

module.exports = {
  configurado,
  criarPerfil,
  abrir,
  conectar,
  encerrar,
  apagarPerfil,
  telaAoVivo,
  ErroDoNavegador,
};
