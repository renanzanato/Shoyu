import handler from "pages/api/v1/mcp.js";

function respostaFalsa() {
  const res = { codigo: null, corpo: null };
  res.status = (codigo) => {
    res.codigo = codigo;
    return res;
  };
  res.json = (corpo) => {
    res.corpo = corpo;
    return res;
  };
  res.end = () => res;
  return res;
}

describe("POST /api/v1/mcp", () => {
  test("sem chave configurada responde 503", async () => {
    delete process.env.SHOYU_MCP_CHAVE;
    const res = respostaFalsa();
    await handler({ method: "POST", headers: {}, body: {} }, res);
    expect(res.codigo).toBe(503);
  });

  test("initialize com a chave responde o protocolo", async () => {
    process.env.SHOYU_MCP_CHAVE = "chave-de-teste";
    const res = respostaFalsa();
    await handler(
      {
        method: "POST",
        headers: { authorization: "Bearer chave-de-teste" },
        body: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      },
      res,
    );
    expect(res.codigo).toBe(200);
    expect(res.corpo.result.protocolVersion).toBe("2025-03-26");
    delete process.env.SHOYU_MCP_CHAVE;
  });
});
