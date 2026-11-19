const apresentacao = require("../../../models/apresentacao.js");

describe("mascararCnpj", () => {
  test.each([
    ["", ""],
    ["12", "12"],
    ["123", "12.3"],
    ["12345", "12.345"],
    ["123456", "12.345.6"],
    ["12345678", "12.345.678"],
    ["123456789", "12.345.678/9"],
    ["123456780001", "12.345.678/0001"],
    ["1234567800019", "12.345.678/0001-9"],
    ["12345678000190", "12.345.678/0001-90"],
    ["12.345.678/0001-90", "12.345.678/0001-90"],
    ["123456780001901234", "12.345.678/0001-90"],
    ["12abc34501de35", "12.ABC.345/01DE-35"],
    ["12-34 5", "12.345"],
  ])("%p vira %p", (digitado, mascarado) => {
    expect(apresentacao.mascararCnpj(digitado)).toBe(mascarado);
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
    expect(apresentacao.formatarValor(valor).replace(/\s/g, " ")).toBe(texto);
  });
});

describe("formatarPrazo", () => {
  test("mostra a data e a hora de Brasília, qualquer que seja o fuso do servidor", () => {
    expect(apresentacao.formatarPrazo("2026-11-24T19:00:00.000Z")).toBe(
      "24/11/2026 às 16:00 (horário de Brasília)",
    );
  });

  test("perto da meia-noite, o dia é o de Brasília", () => {
    expect(apresentacao.formatarPrazo("2026-11-25T02:30:00Z")).toBe(
      "24/11/2026 às 23:30 (horário de Brasília)",
    );
  });

  test("sem prazo", () => {
    expect(apresentacao.formatarPrazo(null)).toBe("sem prazo informado");
  });
});

describe("formatarQuantidade", () => {
  test.each([
    [10, "10"],
    [1500, "1.500"],
    [2.5, "2,5"],
    [null, "não informada"],
  ])("%p vira %p", (quantidade, texto) => {
    expect(apresentacao.formatarQuantidade(quantidade)).toBe(texto);
  });
});

describe("cidadeUf", () => {
  test.each([
    [["SAO PAULO", "SP"], "SAO PAULO/SP"],
    [[null, "SP"], "SP"],
    [["SAO PAULO", null], "SAO PAULO"],
    [[null, null], "local não informado"],
  ])("%p vira %p", ([cidade, uf], texto) => {
    expect(apresentacao.cidadeUf(cidade, uf)).toBe(texto);
  });
});

describe("faltamDias", () => {
  // 18/11/2026, 09:00 em Brasília.
  const AGORA = new Date("2026-11-18T12:00:00Z");

  test.each([
    ["2026-11-18T22:00:00Z", "fecha hoje"],
    ["2026-11-19T02:30:00Z", "fecha hoje"],
    ["2026-11-19T15:00:00Z", "falta 1 dia"],
    ["2026-11-24T19:00:00Z", "faltam 6 dias"],
    ["2026-11-18T11:00:00Z", "prazo encerrado"],
    [null, null],
  ])("prazo %p: %p", (prazo, texto) => {
    expect(apresentacao.faltamDias(prazo, AGORA)).toBe(texto);
  });
});

describe("detalhamentoEmTexto", () => {
  test("cada critério com os pontos e o máximo", () => {
    expect(
      apresentacao.detalhamentoEmTexto(
        { ramo: 40, palavras: 20, localizacao: 15, prazo: 10 },
        { ramo: 40, palavras: 30, localizacao: 20, prazo: 10 },
      ),
    ).toEqual([
      "Ramo 40/40",
      "Palavras-chave 20/30",
      "Localização 15/20",
      "Prazo 10/10",
    ]);
  });
});

describe("textoDoResumo", () => {
  test("o que compra e a quantidade principal", () => {
    expect(
      apresentacao.textoDoResumo({
        o_que_compra: "Luvas de procedimento.",
        quantidade_principal: "1000 caixas",
      }),
    ).toBe("Luvas de procedimento. Quantidade principal: 1000 caixas.");
  });

  test("sem quantidade", () => {
    expect(
      apresentacao.textoDoResumo({
        o_que_compra: "Luvas de procedimento",
        quantidade_principal: null,
      }),
    ).toBe("Luvas de procedimento.");
  });

  test("sem resumo: null", () => {
    expect(apresentacao.textoDoResumo(null)).toBeNull();
  });
});

describe("formatarTelefone", () => {
  test.each([
    ["+5511988887777", "(11) 98888-7777"],
    // Números antigos que o WhatsApp manda sem o 9.
    ["+551188887777", "(11) 8888-7777"],
    ["+14155550123", "+14155550123"],
    [null, ""],
  ])("%s → %s", (telefone, esperado) => {
    expect(apresentacao.formatarTelefone(telefone)).toBe(esperado);
  });
});
