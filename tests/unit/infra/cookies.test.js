const cookies = require("../../../infra/cookies.js");

afterEach(() => {
  jest.replaceProperty(process.env, "NODE_ENV", "test");
});

describe("criar", () => {
  test("httpOnly, SameSite=Lax, no site todo e com a duração em segundos", () => {
    expect(cookies.criar("shoyu_sessao", "abc", { segundos: 60 })).toBe(
      "shoyu_sessao=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax",
    );
  });

  test("Secure em produção, onde o site é HTTPS", () => {
    jest.replaceProperty(process.env, "NODE_ENV", "production");

    expect(cookies.criar("shoyu_sessao", "abc", { segundos: 60 })).toBe(
      "shoyu_sessao=abc; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure",
    );
  });

  test("codifica o valor", () => {
    expect(cookies.criar("x", "a b;c", { segundos: 1 })).toMatch(
      /^x=a%20b%3Bc;/,
    );
  });
});

describe("apagar", () => {
  test("mesmo cookie, vazio e já vencido", () => {
    expect(cookies.apagar("shoyu_sessao")).toBe(
      "shoyu_sessao=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    );
  });
});
