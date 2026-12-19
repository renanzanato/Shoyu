// Chance de vitoria (plano Pro): taxa base do segmento com encolhimento
// hierarquico Beta, ajustes nomeados em log-odds com teto, faixa da
// incerteza da amostra. Sem base minima nao ha numero: sem base
// suficiente ainda. Nunca 0 nem 100.
const MINIMO_SEMELHANTES = 30;
const FORCA_PRIOR = 30;
const TETO_AJUSTE = 0.7;
const TETO_TOTAL = 1.5;

function limitar(valor, minimo, maximo) {
  return Math.min(maximo, Math.max(minimo, valor));
}
function arredondar(valor) {
  return Math.round(valor * 1000) / 1000;
}

function estimarChanceVitoria({
  semelhantes = 0,
  vitorias = 0,
  taxaBaseSegmento = 0.1,
  ajustes = [],
  elegivel = true,
  pendencias = [],
} = {}) {
  const base = { semelhantes, minimo: MINIMO_SEMELHANTES };
  if (!elegivel) {
    return {
      estado: "inelegivel",
      chance: null,
      faixa: null,
      base,
      pendencias,
      fatores: [],
      versaoModelo: "chance-v1",
      mensagem: "Fora da disputa ate resolver as pendencias nomeadas.",
    };
  }
  if (semelhantes < MINIMO_SEMELHANTES) {
    return {
      estado: "sem_base_suficiente",
      chance: null,
      faixa: null,
      base,
      pendencias: [],
      fatores: [],
      versaoModelo: "chance-v1",
      mensagem:
        "Sem base suficiente ainda para estimar a chance neste segmento.",
    };
  }
  const taxaBase = limitar(taxaBaseSegmento, 0.01, 0.95);
  const taxaEncolhida =
    (vitorias + FORCA_PRIOR * taxaBase) / (semelhantes + FORCA_PRIOR);
  const fatores = ajustes.map((ajuste) => ({
    nome: ajuste.nome,
    logOddsAplicado: arredondar(
      limitar(ajuste.logOdds || 0, -TETO_AJUSTE, TETO_AJUSTE),
    ),
  }));
  const total = limitar(
    fatores.reduce((soma, fator) => soma + fator.logOddsAplicado, 0),
    -TETO_TOTAL,
    TETO_TOTAL,
  );
  const logOdds = Math.log(taxaEncolhida / (1 - taxaEncolhida)) + total;
  const chanceBruta = 1 / (1 + Math.exp(-logOdds));
  const chance = limitar(chanceBruta, 0.01, 0.95);
  const erroPadrao = Math.sqrt(
    (chance * (1 - chance)) / (semelhantes + FORCA_PRIOR),
  );
  const margem = 1.28 * erroPadrao;
  return {
    estado: "estimada",
    chance: arredondar(chance),
    faixa: {
      minima: arredondar(limitar(chance - margem, 0.005, 0.99)),
      maxima: arredondar(limitar(chance + margem, 0.005, 0.99)),
    },
    base,
    pendencias: [],
    fatores,
    versaoModelo: "chance-v1",
    mensagem:
      "Chance condicional a participar; sem preco pretendido, assume o desconto tipico vencedor do segmento.",
  };
}

module.exports = { estimarChanceVitoria };
