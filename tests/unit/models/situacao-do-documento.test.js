const {
  calcularSituacao,
  DIAS_DE_AVISO,
  TEXTOS,
  resumir,
  textoDoResumo,
} = require("../../../models/situacao-do-documento.js");

// Meio-dia em Brasília (UTC-3) do dia dado.
function meioDia(data) {
  return new Date(`${data}T15:00:00Z`);
}

const CERTIDAO = { tipo: "certidao_federal", validade: "2027-03-31" };

describe("calcularSituacao", () => {
  test("sem documento enviado: faltando", () => {
    expect(calcularSituacao(null, meioDia("2027-01-10"))).toBe("faltando");
    expect(calcularSituacao(undefined, meioDia("2027-01-10"))).toBe("faltando");
  });

  test("documento sem validade (contrato social): válida", () => {
    expect(
      calcularSituacao(
        { tipo: "contrato_social", validade: null },
        meioDia("2030-01-01"),
      ),
    ).toBe("valida");
  });

  test("validade longe: válida", () => {
    expect(calcularSituacao(CERTIDAO, meioDia("2027-01-10"))).toBe("valida");
  });

  test(`faltando ${DIAS_DE_AVISO} dias ou menos: vence em breve`, () => {
    // 31/03 - 15 dias = 16/03.
    expect(DIAS_DE_AVISO).toBe(15);
    expect(calcularSituacao(CERTIDAO, meioDia("2027-03-15"))).toBe("valida");
    expect(calcularSituacao(CERTIDAO, meioDia("2027-03-16"))).toBe(
      "vence_em_breve",
    );
    expect(calcularSituacao(CERTIDAO, meioDia("2027-03-30"))).toBe(
      "vence_em_breve",
    );
  });

  test("no dia exato do vencimento ainda vale (vence em breve)", () => {
    expect(calcularSituacao(CERTIDAO, meioDia("2027-03-31"))).toBe(
      "vence_em_breve",
    );
  });

  test("no dia seguinte: vencida", () => {
    expect(calcularSituacao(CERTIDAO, meioDia("2027-04-01"))).toBe("vencida");
    expect(calcularSituacao(CERTIDAO, meioDia("2028-01-01"))).toBe("vencida");
  });

  test("o dia é o de Brasília, não o de Londres", () => {
    // 01/04 às 02h em UTC ainda é 31/03 às 23h em Brasília: vale.
    expect(calcularSituacao(CERTIDAO, new Date("2027-04-01T02:00:00Z"))).toBe(
      "vence_em_breve",
    );
    // 01/04 à 00h01 em Brasília: venceu.
    expect(calcularSituacao(CERTIDAO, new Date("2027-04-01T03:01:00Z"))).toBe(
      "vencida",
    );
  });

  test("aceita a data de hoje como texto ou número", () => {
    expect(calcularSituacao(CERTIDAO, "2027-04-01T15:00:00Z")).toBe("vencida");
    expect(calcularSituacao(CERTIDAO, Date.parse("2027-01-10T15:00:00Z"))).toBe(
      "valida",
    );
  });

  test("não mexe no documento", () => {
    const documento = { ...CERTIDAO };

    calcularSituacao(documento, meioDia("2027-04-01"));

    expect(documento).toEqual(CERTIDAO);
  });
});

test("o texto de cada situação", () => {
  expect(TEXTOS).toEqual({
    valida: "Válida",
    vence_em_breve: "Vence em breve",
    vencida: "Vencida",
    faltando: "Faltando",
  });
});

describe("resumo", () => {
  const SITUACOES = [
    "valida",
    "valida",
    "valida",
    "valida",
    "valida",
    "vence_em_breve",
    "vencida",
    "faltando",
    "faltando",
  ];

  test("conta cada situação", () => {
    expect(resumir(SITUACOES)).toEqual({
      valida: 5,
      vence_em_breve: 1,
      vencida: 1,
      faltando: 2,
    });
  });

  test("o texto do topo da tela", () => {
    expect(textoDoResumo(resumir(SITUACOES))).toBe(
      "5 válidos, 1 vence em breve, 1 vencido, 2 faltando",
    );
  });

  test("singular e plural", () => {
    expect(
      textoDoResumo({ valida: 1, vence_em_breve: 2, vencida: 0, faltando: 1 }),
    ).toBe("1 válido, 2 vencem em breve, 0 vencidos, 1 faltando");
  });
});
