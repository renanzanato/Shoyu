// Alerta iniciado pelo Shoyu no WhatsApp oficial: so evento com prazo ou
// resultado (ADR 0003), sempre template de utilidade aprovado pela Meta.
const TEMPLATES = {
  prazo: "shoyu_alerta_prazo",
  resultado: "shoyu_alerta_resultado",
  documento: "shoyu_alerta_documento",
};
const VARIAVEIS = [
  "WHATSAPP_NUMERO",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
];
function montarAlertaWhatsApp({ tipo, empresa, edital, detalhe } = {}) {
  const template = TEMPLATES[tipo];
  if (!template) return null;
  return {
    categoria: "utility",
    template,
    idioma: "pt_BR",
    parametros: [empresa || "", edital || "", detalhe || ""],
  };
}
function estadoDaConfiguracao(env = process.env) {
  const faltando = VARIAVEIS.filter((nome) => !env[nome]);
  return { configurado: faltando.length === 0, faltando };
}
module.exports = { montarAlertaWhatsApp, estadoDaConfiguracao };
