const {
  montarAlertaWhatsApp,
  estadoDaConfiguracao,
} = require("../../../models/alerta-whatsapp");

describe("alerta whatsapp", () => {
  test("prazo vira template de utilidade com parametros nomeados", () => {
    const a = montarAlertaWhatsApp({
      tipo: "prazo",
      empresa: "ACME",
      edital: "Pregao 12/2026",
      detalhe: "abre amanha as 9h",
    });
    expect(a.categoria).toBe("utility");
    expect(a.template).toBe("shoyu_alerta_prazo");
    expect(a.parametros).toEqual([
      "ACME",
      "Pregao 12/2026",
      "abre amanha as 9h",
    ]);
  });
  test("tipo desconhecido nao vira marketing", () => {
    expect(montarAlertaWhatsApp({ tipo: "promo" })).toBeNull();
  });
  test("estado lista faltantes sem expor valores", () => {
    const e = estadoDaConfiguracao({ WHATSAPP_NUMERO: "5511" });
    expect(e.configurado).toBe(false);
    expect(e.faltando).toContain("WHATSAPP_TOKEN");
    expect(JSON.stringify(e)).not.toContain("5511");
  });
});
