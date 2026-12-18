import {
  cidadeUf,
  cnpjSemPontuacao,
  diasAte,
  formatarCnpj,
  formatarPrazo,
  formatarQuantidade,
  formatarValor,
  lerValor,
  prazoCurto,
  textoDosDias,
  valorCurto,
} from "models/apresentacao.js";

describe("formatarCnpj", () => {
  test("CNPJ numérico ganha a pontuação enquanto a pessoa digita", () => {
    expect(formatarCnpj("")).toBe("");
    expect(formatarCnpj(null)).toBe("");
    expect(formatarCnpj(undefined)).toBe("");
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
    expect(cnpjSemPontuacao("12ABC34501DEXY")).toBe("12ABC34501DE");
    expect(cnpjSemPontuacao(null)).toBe("");
    expect(cnpjSemPontuacao(undefined)).toBe("");
  });
});

describe("formatarValor", () => {
  test.each([
    [1234.5, "R$ 1.234,50"],
    [0, "R$ 0,00"],
    [1500000, "R$ 1.500.000,00"],
    [null, "não informado"],
    [undefined, "não informado"],
  ])("%p vira %p", (valor, texto) => {
    // O Intl separa "R$" do número com um espaço que não quebra a linha.
    expect(formatarValor(valor).replace(/\s/g, " ")).toBe(texto);
  });
});

describe("lerValor", () => {
  test.each([
    ["1.234,56", 1234.56],
    ["1.234", 1234],
    ["1.234.567", 1234567],
    ["1234.56", 1234.56],
    ["12.5", 12.5],
    ["25", 25],
    ["R$ 25,00", 25],
    ["0,99", 0.99],
    ["", null],
    [undefined, null],
    ["abc", null],
    ["1,2,3", null],
  ])("%p vira %p", (texto, valor) => {
    expect(lerValor(texto)).toBe(valor);
  });

  test.each([1234, 1234.5, 0.99, 1234567.89])(
    "lê de volta o próprio formatarValor (%p)",
    (valor) => {
      expect(lerValor(formatarValor(valor))).toBe(valor);
    },
  );
});

describe("valorCurto", () => {
  test.each([
    [48000, "R$ 48 mil"],
    [1_250_000, "R$ 1,3 mi"],
    [950, "R$ 950"],
    [null, "valor não informado"],
    [undefined, "valor não informado"],
  ])("%p vira %p", (valor, esperado) => {
    expect(valorCurto(valor)).toBe(esperado);
  });
});

describe("formatarQuantidade", () => {
  test.each([
    [10, "10"],
    [1500, "1.500"],
    [2.5, "2,5"],
    [null, "não informada"],
    [undefined, "não informada"],
  ])("%p vira %p", (quantidade, texto) => {
    expect(formatarQuantidade(quantidade)).toBe(texto);
  });
});

describe("formatarPrazo", () => {
  test("mostra a data e a hora de Brasília, qualquer que seja o fuso do servidor", () => {
    expect(formatarPrazo("2026-11-24T19:00:00.000Z")).toBe(
      "24/11/2026 às 16:00 (horário de Brasília)",
    );
  });

  test("perto da meia-noite, o dia é o de Brasília", () => {
    expect(formatarPrazo("2026-11-25T02:30:00Z")).toBe(
      "24/11/2026 às 23:30 (horário de Brasília)",
    );
  });

  test("sem prazo", () => {
    expect(formatarPrazo(null)).toBe("sem prazo informado");
  });
});

describe("prazoCurto", () => {
  test("mostra dia e mês no fuso de Brasília", () => {
    expect(prazoCurto("2026-11-25T10:00:00-03:00")).toBe("25/11");
    expect(prazoCurto("2026-11-25T02:30:00Z")).toBe("24/11");
    expect(prazoCurto(null)).toBe("sem prazo");
  });
});

describe("diasAte", () => {
  const AGORA = new Date("2026-11-21T15:00:00-03:00");

  test("conta os dias de calendário em Brasília", () => {
    expect(diasAte("2026-11-25T10:00:00-03:00", AGORA)).toBe(4);
    expect(diasAte("2026-11-21T23:00:00-03:00", AGORA)).toBe(0);
    // 02:30 UTC de 22/11 ainda é 23:30 de 21/11 em Brasília.
    expect(diasAte("2026-11-22T02:30:00Z", AGORA)).toBe(0);
    expect(diasAte("2026-11-20T15:00:00-03:00", AGORA)).toBe(-1);
    expect(diasAte(null, AGORA)).toBeNull();
  });
});

describe("textoDosDias", () => {
  test.each([
    [null, null],
    [-1, "prazo encerrado"],
    [0, "fecha hoje"],
    [1, "falta 1 dia"],
    [9, "faltam 9 dias"],
  ])("%p vira %p", (dias, texto) => {
    expect(textoDosDias(dias)).toBe(texto);
  });
});

describe("cidadeUf", () => {
  test.each([
    [["SAO PAULO", "SP"], "SAO PAULO/SP"],
    [[null, "SP"], "SP"],
    [["SAO PAULO", null], "SAO PAULO"],
    [[null, null], "local não informado"],
  ])("%p vira %p", ([cidade, uf], texto) => {
    expect(cidadeUf(cidade, uf)).toBe(texto);
  });
});
