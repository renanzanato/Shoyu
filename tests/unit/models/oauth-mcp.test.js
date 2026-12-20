import oauthMcp from "models/oauth-mcp.js";

describe("oauth do MCP", () => {
  test("aceita o verificador PKCE que gera o desafio S256", () => {
    const verificador = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const desafio = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    expect(oauthMcp.verificadorConfere(verificador, desafio)).toBe(true);
    expect(oauthMcp.verificadorConfere("outro", desafio)).toBe(false);
    expect(oauthMcp.verificadorConfere("", desafio)).toBe(false);
  });

  test("só aceita retorno https ou localhost, sem fragmento", () => {
    expect(
      oauthMcp.enderecoDeRetornoValido(
        "https://chatgpt.com/connector/oauth/abc",
      ),
    ).toBe(true);
    expect(
      oauthMcp.enderecoDeRetornoValido("http://localhost:3000/callback"),
    ).toBe(true);
    expect(
      oauthMcp.enderecoDeRetornoValido("http://exemplo.com/callback"),
    ).toBe(false);
    expect(
      oauthMcp.enderecoDeRetornoValido("https://exemplo.com/cb#frag"),
    ).toBe(false);
    expect(oauthMcp.enderecoDeRetornoValido("javascript:alert(1)")).toBe(false);
  });

  test("monta os metadados de descoberta a partir da origem", () => {
    const origem = "https://shoyu-app.vercel.app";
    const servidor = oauthMcp.metadadosDoServidor(origem);
    expect(servidor.issuer).toBe(origem);
    expect(servidor.authorization_endpoint).toBe(
      origem + "/api/v1/oauth/autorizar",
    );
    expect(servidor.token_endpoint).toBe(origem + "/api/v1/oauth/token");
    expect(servidor.registration_endpoint).toBe(
      origem + "/api/v1/oauth/registrar",
    );
    expect(servidor.code_challenge_methods_supported).toEqual(["S256"]);
    expect(servidor.grant_types_supported).toEqual([
      "authorization_code",
      "refresh_token",
    ]);
    const recurso = oauthMcp.metadadosDoRecurso(origem);
    expect(recurso.resource).toBe(origem + "/api/v1/mcp");
    expect(recurso.authorization_servers).toEqual([origem]);
    expect(recurso.scopes_supported).toEqual(["mcp:read"]);
  });

  test("deriva a origem dos cabeçalhos", () => {
    expect(
      oauthMcp.origemDaRequisicao({
        headers: { host: "shoyu-app.vercel.app", "x-forwarded-proto": "https" },
      }),
    ).toBe("https://shoyu-app.vercel.app");
    expect(
      oauthMcp.origemDaRequisicao({ headers: { host: "localhost:3000" } }),
    ).toBe("http://localhost:3000");
    expect(
      oauthMcp.origemDaRequisicao({ headers: { host: "exemplo.com/caminho" } }),
    ).toBeNull();
  });
});
