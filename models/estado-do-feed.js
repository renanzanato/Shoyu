function avaliarFeed({ editais, qualidade, coleta } = {}) {
  editais = editais || {};
  qualidade = qualidade || {};
  coleta = coleta || {};
  const abertos = editais.abertos || 0;
  const comGarantia = editais.comGarantia || 0;
  const alertas = qualidade.alertas || [];
  const criticos = alertas.filter((a) => a.nivel === "critico");
  const motivos = criticos.map((a) => a.codigo).filter(Boolean);
  if (abertos > 0 && comGarantia === 0 && !motivos.includes("sem_garantia"))
    motivos.push("sem_garantia");
  const degradado = criticos.length > 0 || (abertos > 0 && comGarantia === 0);
  return {
    estado: degradado ? "degradado" : "ok",
    publicavel: !degradado && comGarantia > 0,
    motivos,
    cobertura: abertos ? comGarantia / abertos : 0,
    atraso_minutos:
      qualidade.indicadores?.coleta?.filas?.fundo?.atraso_minutos ??
      qualidade.indicadores?.atrasoDaUltimaColetaIntegraMinutos ??
      null,
    ultima_coleta_integra_em:
      coleta.ultimaIntegraEm ||
      coleta.ultima_coleta_integra_em ||
      qualidade.indicadores?.coleta?.ultimaIntegra?.finalizadaEm ||
      null,
  };
}
module.exports = { avaliarFeed };
