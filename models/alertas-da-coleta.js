// Limiares e alertas da qualidade da coleta. Função pura: monitoramento.qualidade
// mede os indicadores no banco e consome daqui.
const catalogo = require("./catalogo.js");

const UMA_HORA_S = 60 * 60;

// Revisáveis: ver docs/monitoramento.md.
const LIMIARES = {
  // Atraso da última coleta íntegra. Passou das horas de Garantia, a busca
  // começa a esvaziar (models/catalogo.js).
  atrasoAvisoS: 2 * UMA_HORA_S,
  atrasoCriticoS: catalogo.HORAS_DE_GARANTIA * UMA_HORA_S,
  // Coleta sem finalizada_em há mais que isso: foi cortada.
  cortadaS: UMA_HORA_S,
  // Execuções terminadas seguidas sem nenhuma íntegra.
  seguidasSemIntegraCritico: 3,
  // Parte dos editais com prazo aberto fora do feed por falta de conferência
  // recente no PNCP.
  semConferenciaAviso: 0.2,
  semConferenciaCritico: 0.5,
  // Divergências PNCP × origem: aviso quando a taxa passa do dobro da
  // mediana das execuções anteriores; crítico acima da taxa fixa. Os dois
  // só com um mínimo de divergências, para poucos confirmados não
  // dispararem. Linha de base: 5 de 70 (7%) na BLL/BNC em 22/11/2026.
  divergenciaMultiplo: 2,
  divergenciaMinima: 3,
  divergenciaCritica: 0.15,
  execucoesDeReferencia: 24,
  // Cobertura da verificação na origem, só nas plataformas que o Shoyu lê,
  // e só com abertos suficientes para a proporção dizer algo.
  coberturaAviso: 0.5,
  coberturaCritica: 0.2,
  coberturaMinimoDeAbertos: 5,
};

const PROCEDIMENTOS = "docs/monitoramento.md";

function mediana(valores) {
  if (valores.length === 0) return null;

  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);

  return ordenados.length % 2
    ? ordenados[meio]
    : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

function horas(segundosTotais) {
  return `${(segundosTotais / UMA_HORA_S).toFixed(1).replace(".", ",")} h`;
}

function porcentagem(fracao) {
  return `${(fracao * 100).toFixed(1).replace(".", ",")}%`;
}

function alerta(codigo, nivel, mensagem, { valor, limiar }) {
  return {
    codigo,
    nivel,
    mensagem,
    valor,
    limiar,
    procedimento: `${PROCEDIMENTOS}#${codigo.replaceAll("_", "-")}`,
  };
}

// Os alertas dos indicadores, contra os limiares. `anteriores` são os
// indicadores das execuções anteriores (historico), para a tendência.
// Função pura.
function avaliarAlertas(indicadores, anteriores = [], limiares = LIMIARES) {
  const alertas = [];
  const { coleta, exclusoes, origem, cobertura } = indicadores;

  // Coleta atrasada.
  if (!coleta.ultimaIntegra) {
    alertas.push(
      alerta(
        "coleta_atrasada",
        "critico",
        "Nenhuma coleta íntegra registrada.",
        {
          valor: null,
          limiar: limiares.atrasoCriticoS,
        },
      ),
    );
  } else {
    const { atrasoS } = coleta.ultimaIntegra;
    const nivel =
      atrasoS > limiares.atrasoCriticoS
        ? "critico"
        : atrasoS > limiares.atrasoAvisoS
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "coleta_atrasada",
          nivel,
          `A última coleta íntegra terminou há ${horas(atrasoS)}.`,
          {
            valor: atrasoS,
            limiar:
              nivel === "critico"
                ? limiares.atrasoCriticoS
                : limiares.atrasoAvisoS,
          },
        ),
      );
    }
  }

  // Coleta cortada no meio.
  const ultima = coleta.ultima;

  if (ultima?.emAndamentoHaS > limiares.cortadaS) {
    alertas.push(
      alerta(
        "coleta_cortada",
        "aviso",
        `A coleta ${ultima.modo} começou há ${horas(ultima.emAndamentoHaS)} e não terminou (${ultima.paginasPendentes} páginas pendentes).`,
        { valor: ultima.emAndamentoHaS, limiar: limiares.cortadaS },
      ),
    );
  }

  // Falha parcial.
  if (coleta.seguidasSemIntegra >= limiares.seguidasSemIntegraCritico) {
    alertas.push(
      alerta(
        "falha_parcial",
        "critico",
        `${coleta.seguidasSemIntegra} coletas seguidas terminaram com erro ou interrompidas.`,
        {
          valor: coleta.seguidasSemIntegra,
          limiar: limiares.seguidasSemIntegraCritico,
        },
      ),
    );
  } else if (ultima && ultima.situacao !== "em_andamento" && !ultima.integra) {
    alertas.push(
      alerta(
        "falha_parcial",
        "aviso",
        `A última coleta ${ultima.modo} ${ultima.interrompida ? "foi interrompida" : "terminou com erro"}: ${ultima.paginasComErro} páginas e ${ultima.editaisComErro} editais com erro.`,
        { valor: ultima.erros, limiar: 0 },
      ),
    );
  }

  // Feed sem garantia: editais com prazo aberto sem conferência recente.
  if (exclusoes.abertosPeloPrazo > 0) {
    const fracao =
      exclusoes.porMotivo.sem_conferencia_recente / exclusoes.abertosPeloPrazo;
    const nivel =
      fracao > limiares.semConferenciaCritico
        ? "critico"
        : fracao > limiares.semConferenciaAviso
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "feed_sem_garantia",
          nivel,
          `${porcentagem(fracao)} dos editais com prazo aberto estão fora do feed por falta de conferência recente no PNCP.`,
          {
            valor: fracao,
            limiar:
              nivel === "critico"
                ? limiares.semConferenciaCritico
                : limiares.semConferenciaAviso,
          },
        ),
      );
    }
  }

  // Divergências PNCP × origem em alta.
  const taxa = origem.taxaDeDivergencia;

  if (taxa !== null && origem.divergencias >= limiares.divergenciaMinima) {
    const referencia = mediana(
      anteriores
        .slice(0, limiares.execucoesDeReferencia)
        .map((anterior) => anterior?.origem?.taxaDeDivergencia)
        .filter((valor) => typeof valor === "number"),
    );

    if (taxa > limiares.divergenciaCritica) {
      alertas.push(
        alerta(
          "divergencias_em_alta",
          "critico",
          `${origem.divergencias} de ${origem.confirmados} editais confirmados na origem (${porcentagem(taxa)}) divergem do PNCP.`,
          { valor: taxa, limiar: limiares.divergenciaCritica },
        ),
      );
    } else if (
      referencia !== null &&
      taxa > referencia * limiares.divergenciaMultiplo
    ) {
      alertas.push(
        alerta(
          "divergencias_em_alta",
          "aviso",
          `A taxa de divergência PNCP × origem subiu para ${porcentagem(taxa)} (mediana das últimas execuções: ${porcentagem(referencia)}).`,
          { valor: taxa, limiar: referencia * limiares.divergenciaMultiplo },
        ),
      );
    }
  }

  // Cobertura da verificação na origem, só onde o Shoyu lê.
  for (const plataforma of cobertura) {
    if (
      !plataforma.integrada ||
      plataforma.abertos < limiares.coberturaMinimoDeAbertos
    ) {
      continue;
    }

    const nivel =
      plataforma.cobertura < limiares.coberturaCritica
        ? "critico"
        : plataforma.cobertura < limiares.coberturaAviso
          ? "aviso"
          : null;

    if (nivel) {
      alertas.push(
        alerta(
          "cobertura_caiu",
          nivel,
          `${plataforma.plataforma}: só ${plataforma.verificadosNaOrigem} de ${plataforma.abertos} editais abertos (${porcentagem(plataforma.cobertura)}) têm a fase confirmada na origem.`,
          {
            valor: plataforma.cobertura,
            limiar:
              nivel === "critico"
                ? limiares.coberturaCritica
                : limiares.coberturaAviso,
          },
        ),
      );
    }
  }

  return alertas;
}

module.exports = { LIMIARES, avaliarAlertas };
