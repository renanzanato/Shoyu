import metadadosServidor from "pages/api/v1/oauth/metadados-servidor.js";
import metadadosRecurso from "pages/api/v1/oauth/metadados-recurso.js";
import registrar from "pages/api/v1/oauth/registrar.js";
import autorizar from "pages/api/v1/oauth/autorizar.js";
import token from "pages/api/v1/oauth/token.js";
import mcp from "pages/api/v1/mcp.js";

function respostaFalsa() {
  return {
    codigo: null,
    corpo: null,
    cabecalhos: {},
    setHeader(nome, valor) {
      this.cabecalhos[nome.toLowerCase()] = valor;
    },
    status(codigo) {
      this.codigo = codigo;
      return this;
    },
    json(corpo) {
      this.corpo = corpo;
      return this;
    },
    send(corpo) {
      this.corpo = corpo;
      return this;
    },
    end() {
      return this;
    },
  };
}

const cabecalhos = {
  host: "shoyu-app.vercel.app",
  "x-forwarded-proto": "https",
};

describe("oauth do MCP para o ChatGPT", () => {
  test("publica a descoberta do servidor e do recurso", async () => {
    const servidor = respostaFalsa();
    await metadadosServidor({ method: "GET", headers: cabecalhos }, servidor);
    expect(servidor.codigo).toBe(200);
    expect(servidor.corpo.code_challenge_methods_supported).toEqual(["S256"]);
    expect(servidor.corpo.registration_endpoint).toContain(
      "/api/v1/oauth/registrar",
    );
    const recurso = respostaFalsa();
    await metadadosRecurso({ method: "GET", headers: cabecalhos }, recurso);
    expect(recurso.corpo.resource).toBe(
      "https://shoyu-app.vercel.app/api/v1/mcp",
    );
  });

  test("recusa registro com endereço de retorno inseguro", async () => {
    const res = respostaFalsa();
    await registrar(
      {
        method: "POST",
        headers: cabecalhos,
        body: {
          client_name: "ChatGPT",
          redirect_uris: ["http://exemplo.com/cb"],
        },
      },
      res,
    );
    expect(res.codigo).toBe(400);
    expect(res.corpo.error).toBe("invalid_redirect_uri");
  });

  test("recusa troca de token sem PKCE e concessão desconhecida", async () => {
    const semPkce = respostaFalsa();
    await token(
      {
        method: "POST",
        headers: cabecalhos,
        body: {
          grant_type: "authorization_code",
          code: "x",
          client_id: "y",
          redirect_uri: "https://chatgpt.com/cb",
        },
      },
      semPkce,
    );
    expect(semPkce.codigo).toBe(400);
    const desconhecida = respostaFalsa();
    await token(
      { method: "POST", headers: cabecalhos, body: { grant_type: "password" } },
      desconhecida,
    );
    expect(desconhecida.corpo.error).toBe("unsupported_grant_type");
  });

  test("autorização sem PKCE S256 é recusada", async () => {
    const res = respostaFalsa();
    await autorizar(
      { method: "GET", headers: cabecalhos, query: { response_type: "code" } },
      res,
    );
    expect(res.codigo).toBe(400);
  });

  test("MCP sem chave aponta a descoberta OAuth no 401", async () => {
    delete process.env.SHOYU_MCP_CHAVE;
    const res = respostaFalsa();
    await mcp({ method: "POST", headers: cabecalhos, body: {} }, res);
    expect(res.codigo).toBe(401);
    expect(res.cabecalhos["www-authenticate"]).toContain(
      'resource_metadata="https://shoyu-app.vercel.app/.well-known/oauth-protected-resource/api/v1/mcp"',
    );
  });
});
