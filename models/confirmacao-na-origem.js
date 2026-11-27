// Regras puras da Confirmação na origem (relógio injetável). O catálogo
// (models/catalogo.js) e a conferência (models/conferencia-na-origem.js)
// consomem daqui; a validade alinhada ao banco fica no catálogo.
const faseNaOrigem = require("./fase-na-origem.js");
const plataformas = require("./plataformas.js");

const HORA_MS = 60 * 60 * 1000;
// Mesma janela da Garantia do PNCP (models/catalogo.js, HORAS_DE_GARANTIA).
const HORAS_ACEITANDO = 3;
const HORAS_SUSPENSA = 3;
const DIAS_ENCERRADA = 7;

// Até quando vale a confirmação { estado, fase } feita em `confirmadoEm`.
// null se não é confirmação. O "aceitando" vale as 3 h inteiras mesmo que
// o prazo da plataforma acabe antes: é esse prazo, ainda confirmado, que
// fecha o edital.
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

function naoConfirmadoNaOrigem(motivo, extra = {}) {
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

// O estado do edital na plataforma de origem em `agora`.
function estadoNaOrigem(edital, conferencia, agora = new Date()) {
  const fora = faseNaOrigem.semIntegracao(edital?.link_sistema_origem);

  if (fora) {
    return naoConfirmadoNaOrigem(fora.motivo, { plataforma: fora.plataforma });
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
    return naoConfirmadoNaOrigem(ultimaTentativa ?? "nao_conferido", {
      plataforma,
      texto: conferencia?.texto ?? null,
    });
  }

  const confirmadoEm = new Date(conferencia.confirmado_em);
  const valido = conferencia.valido_ate
    ? new Date(conferencia.valido_ate)
    : validoAte(conferencia, confirmadoEm);

  if (!valido || valido < agora) {
    return naoConfirmadoNaOrigem("confirmacao_vencida", {
      plataforma,
      ultimaTentativa,
    });
  }

  const atualizadoNoPncp = edital.data_atualizacao_global
    ? new Date(edital.data_atualizacao_global)
    : null;

  if (atualizadoNoPncp && atualizadoNoPncp > confirmadoEm) {
    return naoConfirmadoNaOrigem("republicado_no_pncp", { plataforma });
  }

  return {
    estado: conferencia.estado,
    fase: conferencia.fase,
    texto: conferencia.texto,
    encerramento: conferencia.encerramento
      ? new Date(conferencia.encerramento)
      : null,
    fonte: {
      nome: plataformas.nome(conferencia.plataforma),
      link: conferencia.url,
    },
    confirmadoEm,
    validoAte: valido,
    motivo: conferencia.motivo ?? null,
    explicacao: faseNaOrigem.explicar(conferencia.motivo),
    plataforma,
  };
}

module.exports = { estadoNaOrigem, validoAte };
