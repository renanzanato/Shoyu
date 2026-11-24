import { ErroDaApi, enviarDocumento } from "models/api-do-painel.js";

// Um fetch de mentira: guarda o pedido e responde o que o teste mandar.
function fetchQueResponde(status, corpo) {
  const pedidos = [];
  async function fetch(url, opcoes) {
    pedidos.push({ url, ...opcoes });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => corpo,
    };
  }

  return { fetch, pedidos };
}

describe("enviarDocumento", () => {
  const ARQUIVO = { name: "cnd federal.pdf", size: 10 };

  test("manda o PDF cru, com o nome e a validade, e devolve o item da API", async () => {
    const item = { tipo: "certidao_federal", situacao: "valida" };
    const { fetch, pedidos } = fetchQueResponde(200, item);

    const resposta = await enviarDocumento(
      "certidao_federal",
      ARQUIVO,
      "2027-03-31",
      { fetch },
    );

    expect(resposta).toEqual(item);
    expect(pedidos).toEqual([
      {
        url: "/api/v1/minha-empresa/documentos/certidao_federal?nome=cnd+federal.pdf&validade=2027-03-31",
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: ARQUIVO,
      },
    ]);
  });

  test("documento que não vence: vai sem validade", async () => {
    const { fetch, pedidos } = fetchQueResponde(200, {});

    await enviarDocumento("balanco", ARQUIVO, null, { fetch });

    expect(pedidos[0].url).toBe(
      "/api/v1/minha-empresa/documentos/balanco?nome=cnd+federal.pdf",
    );
  });

  test("a API recusa: o erro traz a mensagem dela", async () => {
    const { fetch } = fetchQueResponde(415, {
      erro: "Envie o documento em PDF.",
    });

    const envio = enviarDocumento("balanco", ARQUIVO, null, { fetch });

    await expect(envio).rejects.toBeInstanceOf(ErroDaApi);
    await expect(envio).rejects.toThrow("Envie o documento em PDF.");
  });
});
