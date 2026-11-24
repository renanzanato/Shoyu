import { formatarCnpj, cnpjSemPontuacao } from "models/campos.js";

describe("formatarCnpj", () => {
  test("CNPJ numérico ganha a pontuação enquanto a pessoa digita", () => {
    expect(formatarCnpj("26")).toBe("26");
    expect(formatarCnpj("26546")).toBe("26.546");
    expect(formatarCnpj("26546841")).toBe("26.546.841");
    expect(formatarCnpj("265468410001")).toBe("26.546.841/0001");
    expect(formatarCnpj("26546841000192")).toBe("26.546.841/0001-92");
  });

  test("CNPJ colado já pontuado continua igual", () => {
    expect(formatarCnpj("26.546.841/0001-92")).toBe("26.546.841/0001-92");
  });

  test("CNPJ alfanumérico: as letras ficam, em maiúsculas", () => {
    expect(formatarCnpj("12abc34501de35")).toBe("12.ABC.345/01DE-35");
    expect(formatarCnpj("12.ABC.345/01DE-35")).toBe("12.ABC.345/01DE-35");
  });

  test("os dígitos verificadores só aceitam números", () => {
    expect(formatarCnpj("12ABC34501DEXY")).toBe("12.ABC.345/01DE");
  });

  test("corta no 14º caractere e ignora o que não é letra nem número", () => {
    expect(formatarCnpj("12 ABC 345 01DE 35 99")).toBe("12.ABC.345/01DE-35");
  });
});

describe("cnpjSemPontuacao", () => {
  test("devolve os 14 caracteres que a API recebe", () => {
    expect(cnpjSemPontuacao("12.ABC.345/01DE-35")).toBe("12ABC34501DE35");
    expect(cnpjSemPontuacao("26.546.841/0001-92")).toBe("26546841000192");
  });
});
