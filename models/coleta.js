const database = require("../infra/database.js");
const pncp = require("../infra/pncp.js");
const arquivo = require("./arquivo.js");
const edital = require("./edital.js");
const item = require("./item.js");
const ramo = require("./ramo.js");

// Máximo aceito pelo PNCP em /contratacoes/proposta: a especificação da API
// (https://pncp.gov.br/api/consulta/v3/api-docs) define tamanhoPagina entre
// 10 e 50, e pedir 51 devolve 400 "Tamanho de página inválido".
const TAMANHO_MAXIMO_DE_PAGINA = 50;

// Quantas vezes uma página que falhou é pedida de novo.
const REPETICOES = 3;

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Pausa entre uma chamada ao PNCP e a próxima. Pode ser trocada pela variável
// de ambiente COLETA_PAUSA_MS.
function pausaPadrao() {
  return Number(process.env.COLETA_PAUSA_MS ?? 500);
}

const ESPERA_INICIAL_PADRAO_MS = 1000;

// Espera antes da primeira repetição quando o PNCP recusa por excesso de
// chamadas (429). O bloqueio dura dezenas de segundos (cerca de 20 s medidos
// em 17/11/2026) e a API não diz quanto esperar. Com as repetições fica 10 s,
// 20 s e 40 s: 70 s no total, o que ainda cabe no tempo de um lote.
const ESPERA_INICIAL_DE_429_MS = 10_000;

// Tempo de um lote. Passado esse tempo, o lote termina a página em que está
// e para, devolvendo proximaPagina. Uma requisição de mais de 5 minutos é
// cortada pelo fetch do Node (e pela hospedagem), e uma página com muitos
// editais novos leva mais de 1 minuto: 2 minutos deixam folga.
const TEMPO_MAXIMO_DO_LOTE_MS = 2 * 60 * 1000;

// Faz uma chamada ao PNCP, repetindo quando falha. A espera dobra a cada
// repetição (1s, 2s, 4s com o padrão; 10s, 20s, 40s quando o PNCP recusa com
// 429). Se a última repetição falhar, lança o erro dela.
async function comRepeticao(chamada, { esperaInicialMs, esperar }) {
  for (let repeticao = 0; ; repeticao++) {
    try {
      return await chamada();
    } catch (erro) {
      if (repeticao === REPETICOES) throw erro;

      const espera =
        erro.status === 429 ? ESPERA_INICIAL_DE_429_MS : esperaInicialMs;

      await esperar(espera * 2 ** repeticao);
    }
  }
}

// Percorre todas as páginas de propostas abertas do PNCP e entrega os editais
// de cada uma para aoReceberPagina(editais, pagina).
//
// Opções:
// - dataFinal: filtro do PNCP, no formato "AAAAMMDD".
// - tamanhoPagina: editais por página (10 a 50).
// - pausaMs: pausa entre uma página e a próxima, para não sobrecarregar o PNCP.
// - esperaInicialMs: espera antes da primeira repetição de uma página que
//   falhou.
// - paginaInicial: página por onde começar, para continuar uma coleta feita
//   em lotes.
// - limiteDePaginas: quantas páginas coletar, no máximo, nesta chamada.
// - maximoDeFalhasSeguidas: desiste da coleta depois deste tanto de páginas
//   seguidas com erro, porque aí o problema não é de uma página só.
// - tempoMaximoMs: depois deste tempo não começa outra página. Pelo menos
//   uma página é sempre coletada.
// - esperar: função de espera, trocada nos testes.
// - agora: relógio em milissegundos, trocado nos testes.
//
// Uma página com erro é anotada em paginasComErro e a coleta segue para a
// próxima. Devolve um resumo do que aconteceu; nele, proximaPagina diz por
// onde continuar, ou é null quando não há mais o que coletar.
async function coletarPropostasAbertas({
  dataFinal,
  tamanhoPagina = TAMANHO_MAXIMO_DE_PAGINA,
  pausaMs = pausaPadrao(),
  esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
  paginaInicial = 1,
  limiteDePaginas = Infinity,
  maximoDeFalhasSeguidas = 5,
  tempoMaximoMs = TEMPO_MAXIMO_DO_LOTE_MS,
  aoReceberPagina = async () => {},
  esperar = esperarDeVerdade,
  agora = Date.now,
}) {
  const inicio = agora();
  const resumo = {
    // Só sabemos o total depois que a primeira página responde.
    totalPaginas: null,
    paginasColetadas: 0,
    totalEditais: 0,
    paginasComErro: [],
    interrompida: false,
    proximaPagina: null,
  };

  const passouDaUltima = (pagina) =>
    resumo.totalPaginas !== null && pagina > resumo.totalPaginas;

  let falhasSeguidas = 0;
  let pagina = paginaInicial;

  for (; pagina < paginaInicial + limiteDePaginas; pagina++) {
    if (passouDaUltima(pagina)) break;

    if (pagina > paginaInicial) {
      if (agora() - inicio >= tempoMaximoMs) break;

      await esperar(pausaMs);
    }

    try {
      const resposta = await comRepeticao(
        () => pncp.buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }),
        { esperaInicialMs, esperar },
      );

      // A resposta vazia (204) não traz totalPaginas: não há o que percorrer.
      resumo.totalPaginas = resposta.totalPaginas ?? 0;

      await aoReceberPagina(resposta.data, pagina);

      resumo.paginasColetadas++;
      resumo.totalEditais += resposta.data.length;
      falhasSeguidas = 0;
    } catch (erro) {
      resumo.paginasComErro.push({ pagina, erro: erro.message });
      falhasSeguidas++;

      if (falhasSeguidas >= maximoDeFalhasSeguidas) {
        resumo.interrompida = true;
        break;
      }
    }
  }

  if (!resumo.interrompida && !passouDaUltima(pagina)) {
    resumo.proximaPagina = pagina;
  }

  return resumo;
}

const FORMATO_DO_DIA_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

// Dia de Brasília daqui a um ano, no formato do PNCP ("AAAAMMDD"). É o
// dataFinal da coleta: traz os editais com prazo de proposta até lá.
function dataFinalPadrao(agora = new Date()) {
  const [ano, mes, dia] = FORMATO_DO_DIA_EM_BRASILIA.format(agora)
    .split("-")
    .map(Number);

  // Date.UTC acerta sozinho o 29 de fevereiro que não existe no ano seguinte.
  const daquiUmAno = new Date(Date.UTC(ano + 1, mes - 1, dia));

  return daquiUmAno.toISOString().slice(0, 10).replaceAll("-", "");
}

const CONTADOR_DO_RESULTADO = {
  novo: "novos",
  atualizado: "atualizados",
  inalterado: "inalterados",
};

async function criarRegistro() {
  const resultado = await database.query(
    "INSERT INTO coletas DEFAULT VALUES RETURNING id;",
  );

  return resultado.rows[0].id;
}

async function registroExiste(coletaId) {
  const resultado = await database.query({
    text: "SELECT 1 FROM coletas WHERE id = $1;",
    values: [coletaId],
  });

  return resultado.rowCount > 0;
}

// Faz a coleta: percorre as páginas do PNCP, salva cada edital e registra a
// execução na tabela coletas. Aceita as mesmas opções de
// coletarPropostasAbertas.
//
// A coleta inteira demora mais do que uma requisição pode durar, então ela
// pode ser feita em lotes: cada chamada coleta limiteDePaginas páginas e
// devolve coleta_id e proxima_pagina. A chamada seguinte passa esses valores
// em coletaId e paginaInicial, e é somada ao mesmo registro.
//
// Dos editais novos ou atualizados, busca também os itens e os arquivos, com
// a mesma pausa e a mesma repetição das páginas. Os inalterados não são
// buscados de novo.
//
// Um edital que não salva, ou cujos itens não vêm, conta como erro e a coleta
// segue. Devolve os números deste lote, ou null quando o coletaId não existe.
async function executar({ coletaId, ...opcoes } = {}) {
  const inicio = Date.now();
  const {
    pausaMs = pausaPadrao(),
    esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
    esperar = esperarDeVerdade,
  } = opcoes;

  if (coletaId && !(await registroExiste(coletaId))) return null;

  // A coleta é registrada já no começo: se ela for cortada no meio, fica a
  // linha sem finalizada_em como rastro.
  const id = coletaId ?? (await criarRegistro());

  const contagem = {
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    itens: 0,
    arquivos: 0,
  };
  const editaisComErro = [];

  // Busca no PNCP e salva os itens e os arquivos de um edital.
  async function coletarDetalhes({ numeroControlePNCP, contratacao }) {
    await esperar(pausaMs);
    const itens = await comRepeticao(() => pncp.buscarItens(contratacao), {
      esperaInicialMs,
      esperar,
    });

    await esperar(pausaMs);
    const arquivos = await comRepeticao(
      () => pncp.buscarArquivos(contratacao),
      { esperaInicialMs, esperar },
    );

    const itensSalvos = await item.substituirDoEdital(
      numeroControlePNCP,
      itens,
    );
    const arquivosSalvos = await arquivo.substituirDoEdital(
      numeroControlePNCP,
      arquivos,
    );

    // Os itens mudaram: as palavras deles entram na busca do edital.
    await edital.atualizarBusca(numeroControlePNCP);

    // Só agora o edital deixa de estar pendente: se algo acima falhar, a
    // próxima coleta tenta de novo.
    await edital.marcarDetalhesColetados(numeroControlePNCP);

    contagem.itens += itensSalvos;
    contagem.arquivos += arquivosSalvos;
  }

  const resumo = await coletarPropostasAbertas({
    dataFinal: dataFinalPadrao(),
    ...opcoes,
    aoReceberPagina: async (itens, pagina) => {
      for (const itemPncp of itens) {
        try {
          const resultado = await edital.salvar(itemPncp);

          contagem[CONTADOR_DO_RESULTADO[resultado]]++;
        } catch (erro) {
          editaisComErro.push({
            pagina,
            numeroControlePNCP: itemPncp.numeroControlePNCP ?? null,
            erro: erro.message,
          });
        }
      }

      const pendentes = await edital.pendentesDeDetalhes(
        itens.map((itemPncp) => itemPncp.numeroControlePNCP ?? null),
      );

      for (const pendente of pendentes) {
        try {
          await coletarDetalhes(pendente);
        } catch (erro) {
          editaisComErro.push({
            pagina,
            numeroControlePNCP: pendente.numeroControlePNCP,
            erro: `Itens e arquivos: ${erro.message}`,
          });
        }

        // Classifica mesmo se os itens não vieram: aí vale só o objeto, e a
        // próxima coleta refaz com os itens.
        try {
          await ramo.classificarEdital(pendente.numeroControlePNCP);
        } catch (erro) {
          editaisComErro.push({
            pagina,
            numeroControlePNCP: pendente.numeroControlePNCP,
            erro: `Ramos: ${erro.message}`,
          });
        }
      }
    },
  });

  const detalhesDosErros = [...resumo.paginasComErro, ...editaisComErro];

  const resultado = {
    ...contagem,
    erros: detalhesDosErros.length,
    duracao_ms: Date.now() - inicio,
    coleta_id: id,
    proxima_pagina: resumo.proximaPagina,
    interrompida: resumo.interrompida,
  };

  // Soma este lote ao que os lotes anteriores já registraram. A coleta só
  // ganha finalizada_em quando não há próxima página.
  await database.query({
    text: `
      UPDATE coletas
      SET finalizada_em = CASE WHEN $2 THEN now() END,
          duracao_ms = COALESCE(duracao_ms, 0) + $3,
          total_paginas = COALESCE($4, total_paginas),
          paginas_coletadas = paginas_coletadas + $5,
          novos = novos + $6,
          atualizados = atualizados + $7,
          inalterados = inalterados + $8,
          erros = erros + $9,
          detalhes_dos_erros = detalhes_dos_erros || $10::jsonb,
          interrompida = $11,
          itens = itens + $12,
          arquivos = arquivos + $13
      WHERE id = $1;
    `,
    values: [
      id,
      resumo.proximaPagina === null,
      resultado.duracao_ms,
      resumo.totalPaginas,
      resumo.paginasColetadas,
      resultado.novos,
      resultado.atualizados,
      resultado.inalterados,
      resultado.erros,
      JSON.stringify(detalhesDosErros),
      resumo.interrompida,
      resultado.itens,
      resultado.arquivos,
    ],
  });

  return resultado;
}

// A coleta mais recente, do jeito que o /api/v1/status mostra, ou null se
// nenhuma rodou ainda.
async function ultima() {
  const resultado = await database.query(`
    SELECT *
    FROM coletas
    ORDER BY iniciada_em DESC
    LIMIT 1;
  `);

  const coleta = resultado.rows[0];

  if (!coleta) return null;

  let situacao = "em_andamento";

  if (coleta.finalizada_em) {
    situacao = coleta.interrompida ? "interrompida" : "finalizada";
  }

  return {
    iniciadaEm: coleta.iniciada_em,
    finalizadaEm: coleta.finalizada_em,
    situacao,
    duracaoMs: coleta.duracao_ms,
    totalPaginas: coleta.total_paginas,
    paginasColetadas: coleta.paginas_coletadas,
    novos: coleta.novos,
    atualizados: coleta.atualizados,
    inalterados: coleta.inalterados,
    itens: coleta.itens,
    arquivos: coleta.arquivos,
    erros: coleta.erros,
  };
}

exports.coletarPropostasAbertas = coletarPropostasAbertas;
exports.executar = executar;
exports.ultima = ultima;
