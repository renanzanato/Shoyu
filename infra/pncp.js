const URL_BASE = "https://pncp.gov.br/api/consulta/v1";

function montarUrlPropostasAbertas({ dataFinal, pagina, tamanhoPagina }) {
  const url = new URL(`${URL_BASE}/contratacoes/proposta`);

  url.searchParams.set("dataFinal", dataFinal);
  url.searchParams.set("pagina", pagina);
  url.searchParams.set("tamanhoPagina", tamanhoPagina);

  return url.toString();
}

async function buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }) {
  const url = montarUrlPropostasAbertas({ dataFinal, pagina, tamanhoPagina });
  const resposta = await fetch(url);

  // O PNCP responde 204 (sem corpo) quando não há editais para o filtro.
  if (resposta.status === 204) {
    return { data: [] };
  }

  if (!resposta.ok) {
    throw new Error(`PNCP respondeu com status ${resposta.status}: ${url}`);
  }

  return await resposta.json();
}

exports.buscarPropostasAbertas = buscarPropostasAbertas;
