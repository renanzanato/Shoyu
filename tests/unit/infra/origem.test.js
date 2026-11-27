const fs = require("node:fs");
const path = require("node:path");
const origem = require("../../../infra/origem.js");

// Quando a página da plataforma não pode ser lida, infra/origem.js diz por
// quê (erro.motivo), para o model registrar o motivo e não promover a falha
// a confirmação.

const URL_DA_BLL = "https://bllcompras.com/Process/ProcessView?param1=x";

afterEach(() => {
  jest.restoreAllMocks();
});

function resposta(
  corpo,
  { status = 200, cabecalhos = {}, url = URL_DA_BLL } = {},
) {
  const resposta = new Response(corpo, { status, headers: cabecalhos });

  Object.defineProperty(resposta, "url", { value: url });

  return resposta;
}

function simularFetch(implementacao) {
  return jest.spyOn(global, "fetch").mockImplementation(implementacao);
}

async function falhaDe(promessa) {
  try {
    await promessa;
  } catch (erro) {
    return erro;
  }

  throw new Error("não falhou");
}

test("200: o HTML e o endereço depois do redirect", async () => {
  simularFetch(async () =>
    resposta("<html>ok</html>", { url: "https://bllcompras.com/final" }),
  );

  await expect(origem.baixar(URL_DA_BLL)).resolves.toEqual({
    html: "<html>ok</html>",
    urlFinal: "https://bllcompras.com/final",
  });
});

test("a página da BLL tem um reCAPTCHA para baixar documentos: não é bloqueio", async () => {
  const pagina = fs.readFileSync(
    path.join(__dirname, "../../fixtures/origem/bll-homologado.html"),
    "utf8",
  );
  simularFetch(async () => resposta(pagina));

  expect((await origem.baixar(URL_DA_BLL)).html).toBe(pagina);
});

test("a plataforma não respondeu a tempo: timeout", async () => {
  simularFetch(async () => {
    throw new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
  });

  const erro = await falhaDe(origem.baixar(URL_DA_BLL));

  expect(erro).toBeInstanceOf(Error);
  expect(erro.name).toBe("ErroDaOrigem");
  expect(erro.motivo).toBe("timeout");
});

test("DNS ou conexão recusada: link indisponível", async () => {
  simularFetch(async () => {
    throw new TypeError("fetch failed", {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND"), {
        code: "ENOTFOUND",
      }),
    });
  });

  const erro = await falhaDe(origem.baixar(URL_DA_BLL));

  expect(erro.motivo).toBe("link_indisponivel");
  expect(erro.message).toMatch(/ENOTFOUND/);
});

test.each([404, 410, 500, 502])(
  "status %i: link indisponível",
  async (status) => {
    simularFetch(async () => resposta("erro", { status }));

    const erro = await falhaDe(origem.baixar(URL_DA_BLL));

    expect(erro).toMatchObject({ motivo: "link_indisponivel", status });
  },
);

test("429 com Retry-After em segundos: limite de consulta, com quando voltar", async () => {
  simularFetch(async () =>
    resposta("", { status: 429, cabecalhos: { "Retry-After": "120" } }),
  );
  const agora = new Date("2026-11-22T15:00:00Z");

  const erro = await falhaDe(origem.baixar(URL_DA_BLL, { agora: () => agora }));

  expect(erro).toMatchObject({
    motivo: "limite_de_consulta",
    status: 429,
    retomarEm: new Date("2026-11-22T15:02:00Z"),
  });
});

test("503 com Retry-After em data: limite de consulta", async () => {
  simularFetch(async () =>
    resposta("", {
      status: 503,
      cabecalhos: { "Retry-After": "Sun, 22 Nov 2026 15:10:00 GMT" },
    }),
  );

  const erro = await falhaDe(origem.baixar(URL_DA_BLL));

  expect(erro).toMatchObject({
    motivo: "limite_de_consulta",
    retomarEm: new Date("2026-11-22T15:10:00Z"),
  });
});

test("429 sem Retry-After: limite de consulta, sem data", async () => {
  simularFetch(async () => resposta("", { status: 429 }));

  expect(await falhaDe(origem.baixar(URL_DA_BLL))).toMatchObject({
    motivo: "limite_de_consulta",
    retomarEm: null,
  });
});

test("403: bloqueado", async () => {
  simularFetch(async () => resposta("Forbidden", { status: 403 }));

  expect((await falhaDe(origem.baixar(URL_DA_BLL))).motivo).toBe("bloqueado");
});

test("desafio do Cloudflare com status 200 no lugar do edital: bloqueado", async () => {
  simularFetch(async () =>
    resposta(
      '<html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/x"></script></body></html>',
    ),
  );

  expect((await falhaDe(origem.baixar(URL_DA_BLL))).motivo).toBe("bloqueado");
});

test("captcha numa resposta de erro: bloqueado", async () => {
  simularFetch(async () =>
    resposta('<div class="h-captcha" data-sitekey="x"></div>hcaptcha', {
      status: 400,
    }),
  );

  expect((await falhaDe(origem.baixar(URL_DA_BLL))).motivo).toBe("bloqueado");
});
