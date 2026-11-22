const URL_BASE = "https://pncp.gov.br/api/consulta/v1";

// O PNCP às vezes trava sem responder. Sem limite, o fetch do Node espera até
// 5 minutos e o lote da coleta estoura o tempo da requisição. Passado este
// tempo a chamada falha, e quem chamou repete como qualquer outra falha.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 30_000;

// O status vai junto do erro: um 429 (chamadas demais) pede uma espera bem
// maior antes de repetir do que as outras falhas.
function erroDoPncp(resposta, url) {
  const erro = new Error(
    `PNCP respondeu com status ${resposta.status}: ${url}`,
  );

  erro.status = resposta.status;

  return erro;
}

function buscarNoPncp(url, tempoMaximoMs = TEMPO_MAXIMO_DA_CHAMADA_MS) {
  return fetch(url, {
    signal: AbortSignal.timeout(tempoMaximoMs),
  });
}

// A consulta de contratos por órgão leva de 30 a 70 s no PNCP (medido em
// 20/11/2026), qualquer que seja o tamanho da página.
const TEMPO_MAXIMO_DOS_CONTRATOS_DO_ORGAO_MS = 120_000;

function montarUrlPropostasAbertas({ dataFinal, pagina, tamanhoPagina }) {
  const url = new URL(`${URL_BASE}/contratacoes/proposta`);

  url.searchParams.set("dataFinal", dataFinal);
  url.searchParams.set("pagina", pagina);
  url.searchParams.set("tamanhoPagina", tamanhoPagina);

  return url.toString();
}

async function buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }) {
  const url = montarUrlPropostasAbertas({ dataFinal, pagina, tamanhoPagina });
  const resposta = await buscarNoPncp(url);

  // O PNCP responde 204 (sem corpo) quando não há editais para o filtro.
  if (resposta.status === 204) {
    return { data: [] };
  }

  if (!resposta.ok) {
    throw erroDoPncp(resposta, url);
  }

  return await resposta.json();
}

// Contratações que o PNCP atualizou (ou publicou) entre dataInicial e
// dataFinal ("AAAAMMDD"), de uma modalidade só: o PNCP exige o código da
// modalidade nesta consulta. Traz qualquer contratação, aberta ou não; quem
// chama escolhe o que guardar. Os campos são os mesmos da listagem de
// propostas abertas.
async function buscarAtualizadas({
  dataInicial,
  dataFinal,
  modalidade,
  pagina,
  tamanhoPagina,
}) {
  const url = new URL(`${URL_BASE}/contratacoes/atualizacao`);

  url.searchParams.set("dataInicial", dataInicial);
  url.searchParams.set("dataFinal", dataFinal);
  url.searchParams.set("codigoModalidadeContratacao", modalidade);
  url.searchParams.set("pagina", pagina);
  url.searchParams.set("tamanhoPagina", tamanhoPagina);

  const resposta = await buscarNoPncp(url.toString());

  // 204 (sem corpo): nada atualizado na janela.
  if (resposta.status === 204) {
    return { data: [], totalRegistros: 0, totalPaginas: 0 };
  }

  if (!resposta.ok) {
    throw erroDoPncp(resposta, url.toString());
  }

  return await resposta.json();
}

// Itens e arquivos ficam em outra API do PNCP, diferente da de consulta.
// Detalhes e medições em docs/pncp-itens-e-arquivos.md.
const URL_BASE_DAS_CONTRATACOES = "https://pncp.gov.br/api/pncp/v1";

// Sem tamanhoPagina o PNCP devolve só 10 registros. Com 500, quase toda
// contratação vem inteira em uma chamada.
const TAMANHO_DA_PAGINA_DE_DETALHES = 500;

// Busca todas as páginas de um detalhe ("itens" ou "arquivos") de uma
// contratação e devolve tudo em uma lista só.
async function buscarDetalhes(detalhe, { cnpj, ano, sequencial }) {
  const registros = [];

  for (let pagina = 1; ; pagina++) {
    const url = new URL(
      `${URL_BASE_DAS_CONTRATACOES}/orgaos/${cnpj}/compras/${ano}/${sequencial}/${detalhe}`,
    );

    url.searchParams.set("pagina", pagina);
    url.searchParams.set("tamanhoPagina", TAMANHO_DA_PAGINA_DE_DETALHES);

    const resposta = await buscarNoPncp(url.toString());

    // 204 (sem corpo): não há registros, ou acabaram na página anterior.
    if (resposta.status === 204) return registros;

    if (!resposta.ok) {
      throw erroDoPncp(resposta, url);
    }

    const daPagina = await resposta.json();

    registros.push(...daPagina);

    // A resposta não traz o total de páginas: só a página cheia indica que
    // pode haver mais.
    if (daPagina.length < TAMANHO_DA_PAGINA_DE_DETALHES) return registros;
  }
}

// Uma compra pela API de consulta (a mesma que a medição do feed usa).
// Devolve null se o PNCP responder 404.
async function buscarCompra({ cnpj, ano, sequencial }) {
  const url = `${URL_BASE}/orgaos/${cnpj}/compras/${ano}/${sequencial}`;
  const resposta = await buscarNoPncp(url);

  if (resposta.status === 404) return null;

  if (!resposta.ok) throw erroDoPncp(resposta, url);

  return await resposta.json();
}

// Itens de uma contratação, como o PNCP manda. cnpj, ano e sequencial são o
// orgaoCnpj, o anoCompra e o sequencialCompra do edital.
function buscarItens(contratacao) {
  return buscarDetalhes("itens", contratacao);
}

// Arquivos (edital, termo de referência etc.) de uma contratação, como o PNCP
// manda. Cada um traz o link para baixar, não o conteúdo.
function buscarArquivos(contratacao) {
  return buscarDetalhes("arquivos", contratacao);
}

// Uma página de uma listagem da API de consulta. O PNCP responde 204 (sem
// corpo) quando não há nada.
async function buscarPagina(caminho, parametros, tempoMaximoMs) {
  const url = new URL(`${URL_BASE}/${caminho}`);

  for (const [nome, valor] of Object.entries(parametros)) {
    url.searchParams.set(nome, valor);
  }

  const resposta = await buscarNoPncp(url.toString(), tempoMaximoMs);

  if (resposta.status === 204) return { data: [], totalPaginas: 0 };
  if (!resposta.ok) throw erroDoPncp(resposta, url.toString());

  return await resposta.json();
}

// Contratos (e atas, abaixo) que o PNCP incluiu ou atualizou entre
// dataInicial e dataFinal ("AAAAMMDD"), no país todo. Cada um traz o
// numeroControlePncpCompra da compra de onde saiu. tamanhoPagina: até 500.
function buscarContratosAtualizados({
  dataInicial,
  dataFinal,
  pagina,
  tamanhoPagina,
}) {
  return buscarPagina("contratos/atualizacao", {
    dataInicial,
    dataFinal,
    pagina,
    tamanhoPagina,
  });
}

function buscarAtasAtualizadas({
  dataInicial,
  dataFinal,
  pagina,
  tamanhoPagina,
}) {
  return buscarPagina("atas/atualizacao", {
    dataInicial,
    dataFinal,
    pagina,
    tamanhoPagina,
  });
}

// Contratos de um órgão publicados entre dataInicial e dataFinal. O PNCP
// recusa (422) janelas de mais de 365 dias.
function buscarContratosDoOrgao({
  cnpj,
  dataInicial,
  dataFinal,
  pagina,
  tamanhoPagina,
}) {
  return buscarPagina(
    "contratos",
    { dataInicial, dataFinal, cnpjOrgao: cnpj, pagina, tamanhoPagina },
    TEMPO_MAXIMO_DOS_CONTRATOS_DO_ORGAO_MS,
  );
}

// As atas de registro de preço de uma compra. Não trazem o número da
// compra: quem chama já sabe.
async function buscarAtasDaCompra({ cnpj, ano, sequencial }) {
  const url = `${URL_BASE_DAS_CONTRATACOES}/orgaos/${cnpj}/compras/${ano}/${sequencial}/atas`;
  const resposta = await buscarNoPncp(url);

  if (resposta.status === 204) return [];
  if (!resposta.ok) throw erroDoPncp(resposta, url);

  const corpo = await resposta.json();

  return Array.isArray(corpo) ? corpo : (corpo.data ?? []);
}

exports.buscarContratosAtualizados = buscarContratosAtualizados;
exports.buscarAtasAtualizadas = buscarAtasAtualizadas;
exports.buscarContratosDoOrgao = buscarContratosDoOrgao;
exports.buscarAtasDaCompra = buscarAtasDaCompra;
exports.buscarCompra = buscarCompra;
exports.buscarPropostasAbertas = buscarPropostasAbertas;
exports.buscarAtualizadas = buscarAtualizadas;
exports.buscarItens = buscarItens;
exports.buscarArquivos = buscarArquivos;
