const crypto = require("node:crypto");
const whatsapp = require("../../../infra/whatsapp.js");

beforeEach(() => {
  process.env.WHATSAPP_NUMERO = "5511900000000";
  process.env.WHATSAPP_APP_SECRET = "segredo-do-app";
});

afterEach(() => {
  delete process.env.WHATSAPP_NUMERO;
  delete process.env.WHATSAPP_APP_SECRET;
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  jest.restoreAllMocks();
});

function assinar(corpo, segredo = "segredo-do-app") {
  return (
    "sha256=" + crypto.createHmac("sha256", segredo).update(corpo).digest("hex")
  );
}

describe("configurado", () => {
  test("com o número e o segredo do app", () => {
    expect(whatsapp.configurado()).toBe(true);
  });

  test("sem o segredo, não dá para confiar no webhook", () => {
    delete process.env.WHATSAPP_APP_SECRET;

    expect(whatsapp.configurado()).toBe(false);
  });
});

test("link: abre a conversa com o Shoyu já com o texto", () => {
  expect(whatsapp.link("Meu código: BCD234")).toBe(
    "https://wa.me/5511900000000?text=Meu%20c%C3%B3digo%3A%20BCD234",
  );
});

describe("assinaturaValida", () => {
  const corpo = Buffer.from('{"object":"whatsapp_business_account"}');

  test("assinada pela Meta com o segredo do app", () => {
    expect(whatsapp.assinaturaValida(corpo, assinar(corpo))).toBe(true);
  });

  test.each([
    ["outro segredo", assinar(corpo, "outro")],
    ["sem o prefixo", assinar(corpo).replace("sha256=", "")],
    ["vazia", ""],
    ["ausente", undefined],
    ["tamanho errado", "sha256=abc"],
  ])("recusada: %s", (_, assinatura) => {
    expect(whatsapp.assinaturaValida(corpo, assinatura)).toBe(false);
  });

  test("corpo mexido depois de assinado", () => {
    const assinatura = assinar(corpo);

    expect(
      whatsapp.assinaturaValida(Buffer.from(corpo + " "), assinatura),
    ).toBe(false);
  });
});

describe("mensagensDeTexto", () => {
  test("tira de quem veio e o texto de cada mensagem recebida", () => {
    const evento = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  { from: "5511988887777", type: "text", text: { body: "oi" } },
                  { from: "5511988887777", type: "image", image: {} },
                ],
              },
            },
            // Aviso de entrega de mensagem enviada: não tem messages.
            { field: "messages", value: { statuses: [{ id: "x" }] } },
          ],
        },
        {
          changes: [
            {
              field: "messages",
              value: {
                messages: [
                  {
                    from: "5521977776666",
                    type: "text",
                    text: { body: "BCD234" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    expect(whatsapp.mensagensDeTexto(evento)).toEqual([
      { telefone: "+5511988887777", texto: "oi" },
      { telefone: "+5521977776666", texto: "BCD234" },
    ]);
  });

  test("evento estranho: nenhuma mensagem", () => {
    expect(whatsapp.mensagensDeTexto(null)).toEqual([]);
    expect(whatsapp.mensagensDeTexto({ entry: "x" })).toEqual([]);
    expect(
      whatsapp.mensagensDeTexto({
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    { from: "abc", type: "text", text: { body: "x" } },
                  ],
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("responder", () => {
  test("sem o token, não responde (a resposta é opcional)", async () => {
    const fetch = jest.spyOn(global, "fetch");

    await whatsapp.responder("+5511988887777", "Pronto");

    expect(fetch).not.toHaveBeenCalled();
  });

  test("com o token, manda o texto pela API da Meta", async () => {
    process.env.WHATSAPP_TOKEN = "token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "999";
    const fetch = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    await whatsapp.responder("+5511988887777", "Pronto");

    const [url, opcoes] = fetch.mock.calls[0];
    expect(url).toMatch(
      /^https:\/\/graph\.facebook\.com\/v[\d.]+\/999\/messages$/,
    );
    expect(opcoes.headers.authorization).toBe("Bearer token");
    expect(JSON.parse(opcoes.body)).toEqual({
      messaging_product: "whatsapp",
      to: "5511988887777",
      type: "text",
      text: { body: "Pronto" },
    });
  });

  test("falha da Meta não derruba o login", async () => {
    process.env.WHATSAPP_TOKEN = "token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "999";
    jest.spyOn(global, "fetch").mockRejectedValue(new Error("sem rede"));
    jest.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      whatsapp.responder("+5511988887777", "Pronto"),
    ).resolves.toBeUndefined();
  });
});
