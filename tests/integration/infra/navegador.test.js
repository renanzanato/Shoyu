const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const navegador = require("infra/navegador.js");

// A trava da issue #79: nos testes, o Chromium local só fala com esta
// máquina. Mesmo que um teste aponte para o Compras.gov.br ou o gov.br de
// verdade, o pedido nem sai.
jest.setTimeout(30_000);

const AMBIENTE = ["NAVEGADOR_PROVEDOR", "NAVEGADOR_PERFIS_DIR"];
const original = Object.fromEntries(
  AMBIENTE.map((nome) => [nome, process.env[nome]]),
);

let pasta;
let servidor;
let local;
let ligado;
let pagina;

beforeAll(async () => {
  servidor = http.createServer((_, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><title>local</title><p>daqui</p>");
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  local = `http://127.0.0.1:${servidor.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => servidor.close(resolve));
});

beforeEach(async () => {
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), "perfis-trava-"));
  process.env.NAVEGADOR_PROVEDOR = "local";
  process.env.NAVEGADOR_PERFIS_DIR = pasta;
  ligado = await navegador.abrir(await navegador.criarPerfil());
  ({ pagina } = await navegador.conectar(ligado));
});

afterEach(async () => {
  await navegador.encerrar(ligado.id);
  fs.rmSync(pasta, { recursive: true, force: true });
  for (const [nome, valor] of Object.entries(original)) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
});

test("abre as telas desta máquina", async () => {
  await pagina.goto(local);

  await expect(pagina.title()).resolves.toBe("local");
});

test.each([
  "https://www.comprasnet.gov.br/seguro/loginPortal.asp",
  "https://sso.acesso.gov.br/login",
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/",
])("não abre %s", async (endereco) => {
  await expect(pagina.goto(endereco)).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
});

test("nem um recurso de fora dentro de uma tela local", async () => {
  const pedidos = [];
  pagina.on("requestfailed", (pedido) =>
    pedidos.push([pedido.url(), pedido.failure()?.errorText]),
  );
  await pagina.goto(local);

  await pagina.evaluate(() =>
    fetch("https://sso.acesso.gov.br/x").catch(() => null),
  );

  expect(pedidos).toContainEqual([
    "https://sso.acesso.gov.br/x",
    expect.stringMatching(/ERR_BLOCKED_BY_CLIENT/),
  ]);
});
