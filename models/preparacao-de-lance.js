// Preparacao de lance da assistencia ao pregao (#162).
//
// Funcoes puras, sem banco e sem credencial: calculam o piso a partir de
// custo e margem informados, sugerem o proximo lance respeitando o piso e
// o decremento minimo quando conhecido, classificam o estado da sessao e
// exigem confirmacao humana. Nada aqui envia lance nem age sozinho.

function numeroFinito(valor) {
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

function paraCimaEmCentavos(valor) {
  return Math.ceil(valor * 100 - 1e-9) / 100;
}

function paraBaixoEmCentavos(valor) {
  return Math.floor(valor * 100 + 1e-9) / 100;
}

function calcularPiso({ custo, margemPercentual } = {}) {
  const custoNumero = numeroFinito(custo);
  if (custoNumero === null || custoNumero <= 0) {
    return { erro: "Informe um custo maior que zero para calcular o piso." };
  }
  const margem = numeroFinito(margemPercentual);
  if (margem === null || margem < 0) {
    return {
      erro: "Informe uma margem percentual maior ou igual a zero.",
    };
  }
  return { piso: paraCimaEmCentavos(custoNumero * (1 + margem / 100)) };
}

function prepararLance({
  custo,
  margemPercentual,
  melhorLance,
  decrementoMinimo,
  lanceMinimo,
  posicao,
} = {}) {
  const { piso, erro } = calcularPiso({ custo, margemPercentual });
  const base = {
    piso: piso ?? null,
    proximoLance: null,
    requerConfirmacaoHumana: true,
    lanceAutonomo: false,
  };
  if (erro) {
    return { ...base, motivo: erro };
  }
  if (Number(posicao) === 1) {
    return { ...base, motivo: "Voce ja esta na frente; nenhum lance novo." };
  }
  const melhor = numeroFinito(melhorLance);
  if (melhor === null || melhor <= 0) {
    return {
      ...base,
      motivo: "Sem melhor lance conhecido, nao ha proximo lance a sugerir.",
    };
  }
  const decrementoConhecido = numeroFinito(
    decrementoMinimo ?? lanceMinimo,
  );
  const decremento =
    decrementoConhecido !== null && decrementoConhecido > 0
      ? decrementoConhecido
      : 0.01;
  const candidato = paraBaixoEmCentavos(melhor - decremento);
  if (candidato < piso) {
    return {
      ...base,
      motivo:
        "O proximo lance ficaria abaixo do piso; segurar e nao lancar.",
    };
  }
  return {
    ...base,
    proximoLance: candidato,
    motivo:
      decrementoConhecido !== null && decrementoConhecido > 0
        ? "Sugestao respeita o piso e o decremento minimo conhecido."
        : "Sugestao um centavo abaixo do melhor lance, acima do piso.",
  };
}

const ATRASO_DEGRADADO_MS = 2 * 60 * 1000;

function estadoDaSessao({ fase, atualizadoEm, agora, erro } = {}) {
  const instante = agora ? new Date(agora).getTime() : Date.now();
  if (erro) {
    return { estado: "degradada", motivo: "A leitura da sessao falhou." };
  }
  if (fase === "encerrada") {
    return { estado: "encerrada", motivo: "A sessao foi encerrada." };
  }
  if (fase === "aguardando") {
    return { estado: "aguardando", motivo: "A sessao ainda nao abriu." };
  }
  if (fase === "disputa") {
    const atualizado = atualizadoEm
      ? new Date(atualizadoEm).getTime()
      : null;
    if (
      atualizado !== null &&
      Number.isFinite(atualizado) &&
      instante - atualizado > ATRASO_DEGRADADO_MS
    ) {
      return {
        estado: "degradada",
        motivo: "A sessao esta ativa, mas a leitura esta atrasada.",
      };
    }
    return { estado: "ativa", motivo: "A sessao esta em disputa." };
  }
  return {
    estado: "desconhecida",
    motivo: "Ainda nao ha leitura conhecida da sessao.",
  };
}

function alertaDaSessao(estadoAnterior, estadoAtual) {
  if (!estadoAtual || estadoAnterior === estadoAtual) {
    return null;
  }
  if (estadoAtual === "degradada") {
    return {
      nivel: "atencao",
      mensagem: "A leitura da sessao degradou; confira antes de lancar.",
    };
  }
  if (estadoAtual === "ativa") {
    return { nivel: "info", mensagem: "A sessao entrou em disputa." };
  }
  if (estadoAtual === "encerrada") {
    return { nivel: "info", mensagem: "A sessao foi encerrada." };
  }
  return {
    nivel: "info",
    mensagem: `A sessao mudou para ${estadoAtual}.`,
  };
}

function confirmarPreparacao(preparacao, { confirmado } = {}) {
  if (confirmado !== true) {
    return {
      erro: "Confirme explicitamente antes de qualquer lance.",
      confirmado: false,
      lanceAutonomo: false,
    };
  }
  return {
    ...preparacao,
    confirmado: true,
    requerConfirmacaoHumana: true,
    lanceAutonomo: false,
  };
}

module.exports = {
  calcularPiso,
  prepararLance,
  estadoDaSessao,
  alertaDaSessao,
  confirmarPreparacao,
};
