const MODOS_FRESCOR = new Set([
  "incremental",
  "revalidacao",
  "qualidade",
  "sessao-publica",
]);
function filaDoModo(modo) {
  return MODOS_FRESCOR.has(modo) ? "frescor" : "fundo";
}
function data(valor) {
  const d = valor ? new Date(valor) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}
function integra(c) {
  return Boolean(data(c.finalizada_em) && !c.interrompida && !c.erros);
}
function resumirFila(coletas, agora) {
  const ordenadas = [...coletas].sort(
    (a, b) => (data(b.iniciada_em) || 0) - (data(a.iniciada_em) || 0),
  );
  const ultima = ordenadas[0] || null;
  const ultimaIntegra = ordenadas.find(integra) || null;
  const fim = ultimaIntegra ? data(ultimaIntegra.finalizada_em) : null;
  const estado = !ultima
    ? "sem_execucao"
    : !data(ultima.finalizada_em)
      ? "em_execucao"
      : integra(ultima)
        ? "ok"
        : "falhou";
  return {
    estado,
    ultima_execucao_em:
      ultima && data(ultima.iniciada_em)
        ? data(ultima.iniciada_em).toISOString()
        : null,
    ultima_coleta_integra_em: fim ? fim.toISOString() : null,
    atraso_minutos: fim ? Math.max(0, Math.floor((agora - fim) / 60000)) : null,
    execucoes: coletas.slice(0, 5).map((coleta) => ({
      modo: coleta.modo,
      iniciada_em:
        coleta.iniciada_em instanceof Date
          ? coleta.iniciada_em.toISOString()
          : coleta.iniciada_em,
      finalizada_em:
        coleta.finalizada_em instanceof Date
          ? coleta.finalizada_em.toISOString()
          : coleta.finalizada_em,
      estado: !coleta.finalizada_em
        ? "em_execucao"
        : coleta.interrompida || coleta.erros > 0
          ? "falhou"
          : "integra",
      interrompida: Boolean(coleta.interrompida),
      erros: coleta.erros || 0,
      registros: coleta.total_registros || 0,
      paginas: coleta.total_paginas || 0,
      itens: coleta.itens || 0,
      chamadas: coleta.chamadas || 0,
    })),
    erros_ultima_execucao: ultima ? ultima.erros || 0 : null,
    evidencia: ultimaIntegra
      ? {
          modo: ultimaIntegra.modo,
          registros: ultimaIntegra.total_registros || 0,
          paginas: ultimaIntegra.total_paginas || 0,
          itens: ultimaIntegra.itens || 0,
          chamadas: ultimaIntegra.chamadas || 0,
        }
      : null,
  };
}
function resumirFilas(coletas = [], agora = new Date()) {
  return {
    frescor: resumirFila(
      coletas.filter((c) => filaDoModo(c.modo) === "frescor"),
      agora,
    ),
    fundo: resumirFila(
      coletas.filter((c) => filaDoModo(c.modo) === "fundo"),
      agora,
    ),
  };
}
module.exports = { resumirFilas };
