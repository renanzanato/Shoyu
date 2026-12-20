import oauthMcp from "models/oauth-mcp.js";

describe("oauth do MCP", () => {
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
