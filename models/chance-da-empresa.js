const database = require("../infra/database.js");
const { estimarChanceVitoria } = require("./chance-de-vitoria.js");
const { assinaturaEhPro, precoProConfigurado } = require("./plano-pro.js");

// A chance de vitória de uma empresa, com o gate do plano Pro no servidor:
// é o mesmo serviço para o MCP (estimar_chance_vitoria) e para o painel
// (GET /api/v1/minha-empresa/chance). Quem não é Pro recebe o bloqueio, sem
// número. Quem é Pro recebe a estimativa de models/chance-de-vitoria.js:
// enquanto não há histórico de pregões encerrados do segmento, o modelo
// recebe zero semelhantes e responde sem base suficiente, sem inventar
// número.
async function chanceDaEmpresa(empresaId) {
  let assinatura = null;

  if (empresaId) {
    const resultado = await database.query({
      text: "SELECT situacao, valida_ate FROM assinaturas WHERE empresa_id = $1",
      values: [empresaId],
    });
    assinatura = resultado.rows[0] || null;
  }

  if (!assinaturaEhPro(assinatura)) {
    return {
      estado: "bloqueado_plano_pro",
      chance: null,
      faixa: null,
      preco_pro_centavos: precoProConfigurado(),
      mensagem:
        "A chance de vitoria e exclusiva do plano Pro. Sem assinatura Pro ativa, nenhum numero e mostrado.",
    };
  }

  return {
    ...estimarChanceVitoria({ semelhantes: 0 }),
    dados_faltantes: [
      "historico de pregoes encerrados do segmento (vencedor, valor homologado, participantes, desconto vencedor)",
    ],
  };
}

module.exports = { chanceDaEmpresa };
