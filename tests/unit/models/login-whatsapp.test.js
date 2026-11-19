const loginWhatsapp = require("../../../models/login-whatsapp.js");

describe("gerarCodigo", () => {
  test("6 caracteres, sem vogais nem caracteres que se confundem (0/O, 1/I)", () => {
    for (let vez = 0; vez < 200; vez++) {
      expect(loginWhatsapp.gerarCodigo()).toMatch(
        /^[BCDFGHJKLMNPQRSTVWXZ23456789]{6}$/,
      );
    }
  });

  test("aleatório", () => {
    const codigos = new Set(
      Array.from({ length: 50 }, () => loginWhatsapp.gerarCodigo()),
    );

    expect(codigos.size).toBe(50);
  });
});

describe("codigosNoTexto", () => {
  test("acha o código na mensagem pronta", () => {
    expect(
      loginWhatsapp.codigosNoTexto(loginWhatsapp.mensagemPronta("BCD234")),
    ).toEqual(["BCD234"]);
  });

  test("aceita minúsculas, espaços e o código sozinho", () => {
    expect(loginWhatsapp.codigosNoTexto("  bcd234 ")).toEqual(["BCD234"]);
  });

  test("palavras comuns não viram código", () => {
    expect(
      loginWhatsapp.codigosNoTexto("Quero entrar no Shoyu, código abaixo"),
    ).toEqual([]);
  });

  test("sem texto", () => {
    expect(loginWhatsapp.codigosNoTexto(undefined)).toEqual([]);
  });
});
