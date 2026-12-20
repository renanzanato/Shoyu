const mcp = require("models/mcp");

describe("mcp", () => {
  const buscar = jest.fn(async (filtros) => ({
    itens: [{ id: "1", objeto: "Papel" }],
    total: 1,
    filtros,
  }));
  const validar = jest.fn((entrada) => {
    if (entrada.uf && entrada.uf.length !== 2) {
      const e = new Error("uf inválida");
      e.nome = "ValidationError";
      throw e;
    }
    return { ...entrada, por_pagina: Math.min(entrada.por_pagina || 20, 50) };
  });
  const estimarChance = jest.fn(async () => ({
    estado: "bloqueado_plano_pro",
    chance: null,
  }));
  const tratar = (pedido) =>
    mcp.tratarPedido(pedido, { buscar, validar, estimarChance });

  test("initialize negocia o protocolo", async () => {
    const r = await tratar({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26" },
    });
    expect(r.result.protocolVersion).toBe("2025-03-26");
    expect(r.result.serverInfo.name).toBe("shoyu");
  });

  test("tools/list expõe buscar_editais", async () => {
    const r = await tratar({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect(r.result.tools.map((t) => t.name)).toEqual([
      "preparar_lance",
      "buscar_editais",
      "detalhar_edital",
      "listar_itens_do_edital",
      "listar_documentos_do_edital",
      "estimar_chance_vitoria",
    ]);
  });

  test("tools/call buscar_editais valida e pagina", async () => {
    const r = await tratar({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "buscar_editais",
        arguments: { termo: "papel", uf: "SP", por_pagina: 500 },
      },
    });
    expect(validar).toHaveBeenCalled();
    expect(buscar).toHaveBeenCalledWith(
      expect.objectContaining({ palavra: "papel", uf: "SP" }),
      { pagina: 1, porPagina: 50 },
    );
    expect(JSON.parse(r.result.content[0].text).total).toBe(1);
  });

  test("parâmetro inválido vira erro -32602", async () => {
    const r = await tratar({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "buscar_editais", arguments: { uf: "SPP" } },
    });
    expect(r.error.code).toBe(-32602);
  });

  test("método desconhecido vira erro -32601 e notificação não responde", async () => {
    expect(
      (await tratar({ jsonrpc: "2.0", id: 5, method: "nada" })).error.code,
    ).toBe(-32601);
    expect(
      await tratar({ jsonrpc: "2.0", method: "notifications/initialized" }),
    ).toBeNull();
  });

  test("chave confere em tempo constante e ausência é recusada", () => {
    expect(mcp.chaveConfere("Bearer abc", "abc")).toBe(true);
    expect(mcp.chaveConfere("Bearer xyz", "abc")).toBe(false);
    expect(mcp.chaveConfere(undefined, "abc")).toBe(false);
    expect(mcp.chaveConfere("Bearer abc", undefined)).toBe(false);
  });
});

test("tools/call buscar_editais traduz termo e paginacao para o catalogo real", async () => {
  const catalogo = require("models/catalogo");
  const buscar = jest.fn(async () => []);
  const r = await mcp.tratarPedido(
    {
      jsonrpc: "2.0",
      id: 99,
      method: "tools/call",
      params: {
        name: "buscar_editais",
        arguments: { termo: "computador", pagina: 1, por_pagina: 20 },
      },
    },
    { buscar, validar: catalogo.validar },
  );
  expect(r.error).toBeUndefined();
  expect(buscar).toHaveBeenCalledWith(
    expect.objectContaining({ palavra: "computador" }),
    { pagina: 1, porPagina: 20 },
  );
});

test("tools/call estimar_chance_vitoria delega e exige edital_id", async () => {
  const estimarChance = jest.fn(async () => ({
    estado: "bloqueado_plano_pro",
    chance: null,
  }));
  const tratar = (pedido) => mcp.tratarPedido(pedido, { estimarChance });
  const ok = await tratar({
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: { name: "estimar_chance_vitoria", arguments: { edital_id: "e1" } },
  });
  expect(estimarChance).toHaveBeenCalledWith({ edital_id: "e1" });
  expect(JSON.parse(ok.result.content[0].text).estado).toBe(
    "bloqueado_plano_pro",
  );
  const semId = await tratar({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: { name: "estimar_chance_vitoria", arguments: {} },
  });
  expect(semId.error.code).toBe(-32602);
});
