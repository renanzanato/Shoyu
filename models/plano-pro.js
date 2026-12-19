// Plano Pro: quem assina ve a chance de vitoria. O preco e decisao do
// Renan e fica configuravel por env; sem env, pendente (null), nunca
// um valor inventado no codigo.
const SITUACOES_PRO = ["active", "trialing", "ativa", "em_dia"];

function assinaturaEhPro(assinatura, agora = new Date()) {
  if (!assinatura || !SITUACOES_PRO.includes(assinatura.situacao)) return false;
  if (!assinatura.valida_ate) return true;
  return new Date(assinatura.valida_ate) >= agora;
}

function precoProConfigurado(env = process.env) {
  const bruto = env.SHOYU_PLANO_PRO_PRECO_CENTAVOS;
  if (!bruto) return null;
  const centavos = Number(bruto);
  return Number.isInteger(centavos) && centavos > 0 ? centavos : null;
}

module.exports = { assinaturaEhPro, precoProConfigurado };
