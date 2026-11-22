const google = require("../../../infra/google.js");

const CLIENT_ID = "cliente-de-teste.apps.googleusercontent.com";

beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  process.env.GOOGLE_CLIENT_SECRET = "segredo-de-teste";
  process.env.SHOYU_URL = "https://shoyu.exemplo.com.br";
});

afterEach(() => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.SHOYU_URL;
  jest.restoreAllMocks();
});

function base64url(objeto) {
  return Buffer.from(JSON.stringify(objeto)).toString("base64url");
}

// Um id_token como o Google devolve: cabeçalho.dados.assinatura. A
// assinatura não é conferida (o token vem direto do Google, por HTTPS).
function idToken(dados) {
  return [base64url({ alg: "RS256" }), base64url(dados), "assinatura"].join(
    ".",
  );
}

function dadosValidos(mudancas = {}) {
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "1234567890",
    email: "maria@exemplo.com.br",
    email_verified: true,
    name: "Maria Souza",
    nonce: "nonce-de-teste",
    exp: Math.floor(Date.now() / 1000) + 300,
    ...mudancas,
  };
}

function simularTroca(status, corpo) {
  return jest.spyOn(global, "fetch").mockResolvedValue(
    new Response(JSON.stringify(corpo), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

describe("configurado", () => {
  test("com o client id, o segredo e o endereço do Shoyu", () => {
    expect(google.configurado()).toBe(true);
  });

  test("falta qualquer um: não", () => {
    delete process.env.GOOGLE_CLIENT_SECRET;

    expect(google.configurado()).toBe(false);
  });
});

test("inicia o login na mesma origem do callback do Google", () => {
  expect(google.urlDeInicio()).toBe(
    "https://shoyu.exemplo.com.br/api/v1/login/google",
  );
});

test("urlDeAutorizacao: código com PKCE, state, nonce e escolha de conta", () => {
  const url = new URL(
    google.urlDeAutorizacao({
      state: "estado",
      codeChallenge: "desafio",
      nonce: "numero",
    }),
  );

  expect(url.origin + url.pathname).toBe(
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: CLIENT_ID,
    redirect_uri: "https://shoyu.exemplo.com.br/api/v1/login/google/callback",
    response_type: "code",
    scope: "openid email profile",
    state: "estado",
    code_challenge: "desafio",
    code_challenge_method: "S256",
    nonce: "numero",
    prompt: "select_account",
  });
});

describe("trocarCodigo", () => {
  test("troca o código e devolve quem entrou", async () => {
    const fetch = simularTroca(200, { id_token: idToken(dadosValidos()) });

    const pessoa = await google.trocarCodigo({
      code: "codigo",
      codeVerifier: "verificador",
      nonce: "nonce-de-teste",
    });

    expect(pessoa).toEqual({
      googleId: "1234567890",
      email: "maria@exemplo.com.br",
      nome: "Maria Souza",
    });

    const [url, opcoes] = fetch.mock.calls[0];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(opcoes.method).toBe("POST");
    expect(Object.fromEntries(new URLSearchParams(opcoes.body))).toEqual({
      grant_type: "authorization_code",
      code: "codigo",
      code_verifier: "verificador",
      client_id: CLIENT_ID,
      client_secret: "segredo-de-teste",
      redirect_uri: "https://shoyu.exemplo.com.br/api/v1/login/google/callback",
    });
  });

  test("e-mail não verificado pelo Google não é guardado", async () => {
    simularTroca(200, {
      id_token: idToken(dadosValidos({ email_verified: false })),
    });

    const pessoa = await google.trocarCodigo({
      code: "c",
      codeVerifier: "v",
      nonce: "nonce-de-teste",
    });

    expect(pessoa.email).toBeNull();
  });

  test.each([
    ["outro emissor", { iss: "https://outro.com" }],
    ["outro aplicativo", { aud: "outro.apps.googleusercontent.com" }],
    ["vencido", { exp: Math.floor(Date.now() / 1000) - 10 }],
    ["outro nonce", { nonce: "nonce-de-outro-login" }],
    ["sem sub", { sub: undefined }],
  ])("token recusado: %s", async (_, mudancas) => {
    simularTroca(200, { id_token: idToken(dadosValidos(mudancas)) });

    await expect(
      google.trocarCodigo({
        code: "c",
        codeVerifier: "v",
        nonce: "nonce-de-teste",
      }),
    ).rejects.toThrow(google.ErroLoginGoogle);
  });

  test("o Google recusou o código", async () => {
    simularTroca(400, { error: "invalid_grant" });

    await expect(
      google.trocarCodigo({
        code: "c",
        codeVerifier: "v",
        nonce: "nonce-de-teste",
      }),
    ).rejects.toThrow(google.ErroLoginGoogle);
  });
});
