const {
  assinaturaEhPro,
  precoProConfigurado,
} = require("../../../models/plano-pro");

describe("plano Pro", () => {
  test("assinatura ativa e valida e Pro", () => {
    expect(
      assinaturaEhPro(
        { situacao: "active", valida_ate: "2027-01-01" },
        new Date("2026-12-19"),
      ),
    ).toBe(true);
  });
  test("sem assinatura, cancelada ou vencida nao e Pro", () => {
    expect(assinaturaEhPro(null)).toBe(false);
    expect(
      assinaturaEhPro({ situacao: "canceled", valida_ate: "2027-01-01" }),
    ).toBe(false);
    expect(
      assinaturaEhPro(
        { situacao: "active", valida_ate: "2020-01-01" },
        new Date("2026-12-19"),
      ),
    ).toBe(false);
  });
  test("preco do Pro e configuravel e pendente sem env", () => {
    expect(precoProConfigurado({})).toBeNull();
    expect(
      precoProConfigurado({ SHOYU_PLANO_PRO_PRECO_CENTAVOS: "4990" }),
    ).toBe(4990);
    expect(
      precoProConfigurado({ SHOYU_PLANO_PRO_PRECO_CENTAVOS: "abc" }),
    ).toBeNull();
  });
});
