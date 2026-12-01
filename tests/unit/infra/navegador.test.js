const navegador = require("infra/navegador.js");

// O navegador na nuvem (Browserbase) da Sessão na plataforma (issue #96).
// Nenhum teste fala com o Browserbase de verdade: o fetch é simulado.
const CHAVE = "chave-de-mentira-do-browserbase";
const AMBIENTE = [
  "NAVEGADOR_PROVEDOR",
  "BROWSERBASE_API_KEY",
  "BROWSERBASE_PROJECT_ID",
  "NODE_ENV",
];
const original = Object.fromEntries(
  AMBIENTE.map((nome) => [nome, process.env[nome]]),
);

let pedidos;

function simularBrowserbase(respostas) {
  pedidos = [];
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url, opcoes) => {
    pedidos.push({
      url,
      metodo: opcoes.method,
      chave: opcoes.headers["x-bb-api-key"],
      corpo: opcoes.body ? JSON.parse(opcoes.body) : undefined,
    });
    const { status = 200, corpo = {} } = respostas.shift() ?? {};

    return new Response(status === 204 ? null : JSON.stringify(corpo), {
      status,
    });
  });
}

beforeEach(() => {
  process.env.NAVEGADOR_PROVEDOR = "browserbase";
  process.env.BROWSERBASE_API_KEY = CHAVE;
  delete process.env.BROWSERBASE_PROJECT_ID;
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const [nome, valor] of Object.entries(original)) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
});

describe("configurado", () => {
  test("Browserbase só com a chave", () => {
    expect(navegador.configurado()).toBe(true);
    delete process.env.BROWSERBASE_API_KEY;
    expect(navegador.configurado()).toBe(false);
  });

  test("sem provedor, não há navegador", () => {
    delete process.env.NAVEGADOR_PROVEDOR;
    expect(navegador.configurado()).toBe(false);
  });

  test("o navegador local nunca abre em produção", () => {
    process.env.NAVEGADOR_PROVEDOR = "local";
    expect(navegador.configurado()).toBe(true);
    process.env.NODE_ENV = "production";
    expect(navegador.configurado()).toBe(false);
  });
});

test("cria o perfil como um Context do Browserbase", async () => {
  simularBrowserbase([{ corpo: { id: "contexto-1" } }]);

  expect(await navegador.criarPerfil()).toBe("contexto-1");
  expect(pedidos).toEqual([
    {
      url: "https://api.browserbase.com/v1/contexts",
      metodo: "POST",
      chave: CHAVE,
      corpo: {},
    },
  ]);
});

test("abre com o perfil salvo, sem resolver captcha e sem gravar a tela", async () => {
  process.env.BROWSERBASE_PROJECT_ID = "projeto-1";
  simularBrowserbase([
    { corpo: { id: "sessao-1", connectUrl: "wss://endereco-secreto" } },
  ]);

  const ligado = await navegador.abrir("contexto-1");

  expect(ligado).toEqual({
    id: "sessao-1",
    endereco: "wss://endereco-secreto",
  });
  expect(pedidos[0].url).toBe("https://api.browserbase.com/v1/sessions");
  expect(pedidos[0].corpo).toEqual({
    projectId: "projeto-1",
    keepAlive: true,
    timeout: 600,
    browserSettings: {
      context: { id: "contexto-1", persist: true },
      solveCaptchas: false,
      recordSession: false,
      logSession: false,
    },
  });
});

test("encerrar pede para soltar a sessão; já encerrada não é erro", async () => {
  simularBrowserbase([{ corpo: {} }, { status: 404 }]);

  await navegador.encerrar("sessao-1");
  await navegador.encerrar("sessao-1");

  expect(pedidos[0]).toMatchObject({
    url: "https://api.browserbase.com/v1/sessions/sessao-1",
    metodo: "POST",
    corpo: { status: "REQUEST_RELEASE" },
  });
});

test("apagar o perfil é DELETE no Context; já apagado não é erro", async () => {
  simularBrowserbase([{ status: 204 }, { status: 404 }]);

  await navegador.apagarPerfil("contexto-1");
  await navegador.apagarPerfil("contexto-1");

  expect(pedidos.map(({ url, metodo }) => [metodo, url])).toEqual([
    ["DELETE", "https://api.browserbase.com/v1/contexts/contexto-1"],
    ["DELETE", "https://api.browserbase.com/v1/contexts/contexto-1"],
  ]);
});

test("o erro do provedor não leva a chave", async () => {
  simularBrowserbase([{ status: 500 }]);

  const erro = await navegador.criarPerfil().catch((falha) => falha);

  expect(erro).toBeInstanceOf(navegador.ErroDoNavegador);
  expect(erro.message).toMatch(/500/);
  expect(erro.message).not.toContain(CHAVE);
});

// Issue #98: a pessoa resolve o captcha ou o código pela tela ao vivo.
test("a tela ao vivo é a da aba aberta, sem a barra do Browserbase", async () => {
  simularBrowserbase([
    {
      corpo: {
        debuggerFullscreenUrl: "https://www.browserbase.com/devtools/geral",
        pages: [
          {
            debuggerFullscreenUrl:
              "https://www.browserbase.com/devtools/inspector.html?wss=aba-1",
          },
        ],
      },
    },
  ]);

  const endereco = await navegador.telaAoVivo("sessao-1");

  expect(pedidos[0]).toMatchObject({
    url: "https://api.browserbase.com/v1/sessions/sessao-1/debug",
    metodo: "GET",
  });
  expect(endereco).toBe(
    "https://www.browserbase.com/devtools/inspector.html?wss=aba-1&navbar=false",
  );
});

test("o navegador local não tem tela ao vivo", async () => {
  process.env.NAVEGADOR_PROVEDOR = "local";

  expect(await navegador.telaAoVivo("qualquer")).toBeNull();
});
