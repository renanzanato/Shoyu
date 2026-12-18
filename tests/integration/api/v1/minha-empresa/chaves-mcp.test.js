import handler from "pages/api/v1/minha-empresa/chaves-mcp.js";
test("rota de chaves MCP exige login", async () => {
  const res = {
    codigo: null,
    corpo: null,
    setHeader() {},
    status(c) {
      this.codigo = c;
      return this;
    },
    json(c) {
      this.corpo = c;
      return this;
    },
  };
  await handler({ method: "GET", headers: {}, query: {} }, res);
  expect(res.codigo).toBe(401);
});
