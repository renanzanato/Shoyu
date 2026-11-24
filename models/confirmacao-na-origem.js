// Quanto tempo vale o que a plataforma de origem confirmou e o estado que o
// resto do Shoyu usa (elegibilidade, busca, páginas). Função pura.
//
// O princípio: o Shoyu só diz que a plataforma confirmou o que ela
// confirmou há pouco. Tentativa que falhou (timeout, link fora do ar,
// limite de consulta), fase que o Shoyu não conhece e plataforma sem
// integração ficam "nao_confirmado", com o motivo, e nunca viram
// confirmação. Uma tentativa que falha também não apaga a confirmação
// anterior que ainda vale (models/conferencia-na-origem.js).
//
// O SQL de models/filtro.js repete estas regras (VALIDA_NA_ORIGEM): mudou
// aqui, muda lá. tests/integration/elegibilidade/consistencia.test.js
// confere que os dois concordam.

const faseNaOrigem = require("./fase-na-origem.js");

const HORA_MS = 60 * 60 * 1000;

// "Aceitando" vale pouco: a plataforma pode suspender ou fechar a qualquer
// momento. É a mesma janela da garantia do PNCP (models/filtro.js).
const HORAS_ACEITANDO = 3;
// Suspensa pode reabrir: vale pouco também.
const HORAS_SUSPENSA = 3;
// Fase que já passou da recepção (disputa, habilitação, homologado,
// cancelado...) não volta para "recebendo propostas" sem o edital ser
// republicado. Vale por dias, para uma falha na consulta não devolver o
// edital ao feed.
const DIAS_ENCERRADA = 7;

// Até quando vale a confirmação { estado, fase } feita em `confirmadoEm`.
// null se não é confirmação. O "aceitando" vale as 3 h inteiras mesmo que
// o prazo da plataforma acabe antes: é esse prazo, ainda confirmado, que
// fecha o edital (models/elegibilidade.js). Se a validade acabasse no
// prazo, o edital cairia nas regras do PNCP, cujo prazo pode ser mais
// tarde.
function validoAte({ estado, fase }, confirmadoEm) {
  const desde = new Date(confirmadoEm).getTime();

  if (estado === "aceitando") {
    return new Date(desde + HORAS_ACEITANDO * HORA_MS);
  }

  if (estado === "nao_aceitando" && fase === "suspensa") {
    return new Date(desde + HORAS_SUSPENSA * HORA_MS);
  }

  if (estado === "nao_aceitando") {
    return new Date(desde + DIAS_ENCERRADA * 24 * HORA_MS);
  }

  return null;
}

function nomeDaPlataforma(id) {
  return faseNaOrigem.PLATAFORMAS.find((p) => p.id === id)?.nome ?? id;
}

function naoConfirmado(motivo, extra = {}) {
  return {
    estado: "nao_confirmado",
    fase: "desconhecida",
    texto: null,
    encerramento: null,
    fonte: null,
    confirmadoEm: null,
    validoAte: null,
    motivo,
    explicacao: faseNaOrigem.explicar(motivo),
    ...extra,
  };
}

// O estado do edital na plataforma de origem, agora.
//
// edital: { link_sistema_origem, data_atualizacao_global }.
// conferencia: a linha de conferencias_na_origem ({ plataforma, url,
// estado, fase, texto, encerramento, confirmado_em, valido_ate,
// conferido_em, tentativa_resultado }), ou null.
//
// Devolve { estado, fase, texto, encerramento, fonte: { nome, link },
// confirmadoEm, validoAte, motivo, explicacao, plataforma }.
function estadoNaOrigem(edital, conferencia, agora = new Date()) {
  const fora = faseNaOrigem.semIntegracao(edital?.link_sistema_origem);

  if (fora) {
    return naoConfirmado(fora.motivo, { plataforma: fora.plataforma });
  }

  const plataforma = faseNaOrigem.plataforma(edital.link_sistema_origem).nome;
  const ultimaTentativa =
    conferencia?.tentativa_resultado &&
    conferencia.tentativa_resultado !== "confirmado"
      ? conferencia.tentativa_resultado
      : null;

  if (
    !conferencia?.confirmado_em ||
    !["aceitando", "nao_aceitando"].includes(conferencia.estado)
  ) {
    return naoConfirmado(ultimaTentativa ?? "nao_conferido", {
      plataforma,
      // O texto da fase que o Shoyu ainda não conhece vai junto.
      texto: conferencia?.texto ?? null,
    });
  }

  const confirmadoEm = new Date(conferencia.confirmado_em);
  const valido = conferencia.valido_ate
    ? new Date(conferencia.valido_ate)
    : validoAte(conferencia, confirmadoEm);

  if (!valido || valido < agora) {
    return naoConfirmado("confirmacao_vencida", {
      plataforma,
      ultimaTentativa,
    });
  }

  const atualizadoNoPncp = edital.data_atualizacao_global
    ? new Date(edital.data_atualizacao_global)
    : null;

  if (atualizadoNoPncp && atualizadoNoPncp > confirmadoEm) {
    return naoConfirmado("republicado_no_pncp", { plataforma });
  }

  return {
    estado: conferencia.estado,
    fase: conferencia.fase,
    texto: conferencia.texto,
    encerramento: conferencia.encerramento
      ? new Date(conferencia.encerramento)
      : null,
    fonte: {
      nome: nomeDaPlataforma(conferencia.plataforma),
      link: conferencia.url,
    },
    confirmadoEm,
    validoAte: valido,
    motivo: conferencia.motivo ?? null,
    explicacao: faseNaOrigem.explicar(conferencia.motivo),
    plataforma,
  };
}

exports.HORAS_ACEITANDO = HORAS_ACEITANDO;
exports.HORAS_SUSPENSA = HORAS_SUSPENSA;
exports.DIAS_ENCERRADA = DIAS_ENCERRADA;
exports.validoAte = validoAte;
exports.estadoNaOrigem = estadoNaOrigem;
