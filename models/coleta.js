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

function novasMedidas() {
  return { chamadas: 0, recusas429: 0, temposEsgotados: 0 };
}

// Faz uma chamada ao PNCP, repetindo quando falha. A espera dobra a cada
// repetição (1s, 2s, 4s com o padrão; 10s, 20s, 40s quando o PNCP recusa com
// 429). Se a última repetição falhar, lança o erro dela.
//
// Cada tentativa é contada em `medidas`: chamadas, recusas429 (o PNCP
// recusou por excesso de chamadas) e temposEsgotados (passou do tempo
// limite da chamada).
async function comRepeticao(
  chamada,
  { esperaInicialMs, esperar, medidas = novasMedidas() },
) {
  for (let repeticao = 0; ; repeticao++) {
    medidas.chamadas++;

    try {
      return await chamada();
    } catch (erro) {
      if (erro.status === 429) medidas.recusas429++;
      if (erro.name === "TimeoutError") medidas.temposEsgotados++;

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
  ...opcoes
}) {
  return percorrerPaginas({
    buscarPagina: (pagina) =>
      pncp.buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }),
    ...opcoes,
  });
}

// Percorre as páginas que buscarPagina(pagina) traz do PNCP, com as pausas,
// repetições e limites descritos em coletarPropostasAbertas. Também aceita:
// - inicio: quando o lote começou (padrão: agora), para o tempo do lote
//   valer para várias chamadas seguidas.
// - medidas: onde contar as chamadas ao PNCP (ver comRepeticao).
async function percorrerPaginas({
  buscarPagina,
  pausaMs = pausaPadrao(),
  esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
  paginaInicial = 1,
  limiteDePaginas = Infinity,
  maximoDeFalhasSeguidas = 5,
  tempoMaximoMs = TEMPO_MAXIMO_DO_LOTE_MS,
  aoReceberPagina = async () => {},
  esperar = esperarDeVerdade,
  agora = Date.now,
  inicio = agora(),
  medidas = novasMedidas(),
}) {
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
      const resposta = await comRepeticao(() => buscarPagina(pagina), {
        esperaInicialMs,
        esperar,
        medidas,
      });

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
  obsoleto: "obsoletos",
};

// Segundos entre o PNCP atualizar o edital (dataAtualizacaoGlobal) e a
// coleta trazer a mudança. null quando o PNCP não informa a data.
function atrasoEmSegundos(itemPncp, agora = Date.now()) {
  const { dataAtualizacaoGlobal } = edital.converter(itemPncp);

  if (!dataAtualizacaoGlobal) return null;

  const atualizadoEm = new Date(dataAtualizacaoGlobal).getTime();

  if (Number.isNaN(atualizadoEm)) return null;

  return Math.max(0, Math.round((agora - atualizadoEm) / 1000));
}

// Busca no PNCP e salva os itens e os arquivos de um edital, e o tira da
// lista de pendentes. Devolve quantos itens e arquivos salvou.
async function salvarDetalhes(
  { numeroControlePNCP, contratacao },
  { pausaMs, esperar, ...repeticao },
) {
  await esperar(pausaMs);
  const itens = await comRepeticao(() => pncp.buscarItens(contratacao), {
    esperar,
    ...repeticao,
  });

  await esperar(pausaMs);
  const arquivos = await comRepeticao(() => pncp.buscarArquivos(contratacao), {
    esperar,
    ...repeticao,
  });

  const itensSalvos = await item.substituirDoEdital(numeroControlePNCP, itens);
  const arquivosSalvos = await arquivo.substituirDoEdital(
    numeroControlePNCP,
    arquivos,
  );

  // Os itens mudaram: as palavras deles entram na busca do edital.
  await edital.atualizarBusca(numeroControlePNCP);

  // Só agora o edital deixa de estar pendente: se algo acima falhar, a
  // próxima coleta tenta de novo.
  await edital.marcarDetalhesColetados(numeroControlePNCP);

  return { itens: itensSalvos, arquivos: arquivosSalvos };
}

// Códigos de modalidade do PNCP. A consulta por data de atualização exige a
// modalidade, então a coleta incremental pergunta uma por uma.
const MODALIDADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

// A contagem só precisa do totalRegistros: pede a menor página aceita.
const TAMANHO_DA_PAGINA_DE_CONTAGEM = 10;

// Não há coleta terminada para a incremental saber desde quando buscar.
class ErroSemColetaAnterior extends Error {
  constructor() {
    super(
      "Não há coleta terminada para servir de ponto de partida. Faça antes uma coleta completa.",
    );

    this.name = "ErroSemColetaAnterior";
  }
}

function diaDoPncp(data) {
  return FORMATO_DO_DIA_EM_BRASILIA.format(data).replaceAll("-", "");
}

// A janela da coleta incremental, em dias de Brasília ("AAAAMMDD"): do dia em
// que a última coleta terminada começou até hoje. Começar pelo início da
// anterior, e não pelo fim, cobre o que mudou enquanto ela rodava; o que vier
// repetido conta como inalterado.
function janelaIncremental(inicioDaUltimaColeta, hoje = new Date()) {
  if (!inicioDaUltimaColeta) throw new ErroSemColetaAnterior();

  return {
    dataInicial: diaDoPncp(inicioDaUltimaColeta),
    dataFinal: diaDoPncp(hoje),
  };
}

// Quando começou a última coleta que terminou sem ser interrompida e sem
// erro. A que terminou com erro não serve de ponto de partida: alguma
// página ou edital pode não ter vindo, e a janela seguinte cobre o mesmo
// período de novo.
async function inicioDaUltimaColetaTerminada() {
  const resultado = await database.query(`
    SELECT iniciada_em
    FROM coletas
    WHERE finalizada_em IS NOT NULL AND NOT interrompida AND erros = 0
    ORDER BY iniciada_em DESC
    LIMIT 1;
  `);

  return resultado.rows[0]?.iniciada_em ?? null;
}

const COLUNAS_DO_REGISTRO = `
  id, modo, plano, total_registros,
  to_char(data_inicial, 'YYYYMMDD') AS data_inicial,
  to_char(data_final, 'YYYYMMDD') AS data_final
`;

async function criarRegistro({ modo, janela }) {
  const resultado = await database.query({
    text: `
      INSERT INTO coletas (modo, data_inicial, data_final)
      VALUES ($1, to_date($2, 'YYYYMMDD'), to_date($3, 'YYYYMMDD'))
      RETURNING ${COLUNAS_DO_REGISTRO};
    `,
    values: [modo, janela?.dataInicial ?? null, janela?.dataFinal ?? null],
  });

  return resultado.rows[0];
}

async function buscarRegistro(coletaId) {
  const resultado = await database.query({
    text: `SELECT ${COLUNAS_DO_REGISTRO} FROM coletas WHERE id = $1;`,
    values: [coletaId],
  });

  return resultado.rows[0] ?? null;
}

// Pergunta ao PNCP quantos registros cada modalidade tem na janela e grava
// no registro da coleta. Devolve { "6": 4694, ... }, só com as que têm algum.
async function planejar(registro, { pausaMs, esperar, ...repeticao }) {
  const plano = {};

  for (const [indice, modalidade] of MODALIDADES.entries()) {
    if (indice > 0) await esperar(pausaMs);

    const resposta = await comRepeticao(
      () =>
        pncp.buscarAtualizadas({
          dataInicial: registro.data_inicial,
          dataFinal: registro.data_final,
          modalidade,
          pagina: 1,
          tamanhoPagina: TAMANHO_DA_PAGINA_DE_CONTAGEM,
        }),
      { esperar, ...repeticao },
    );

    if (resposta.totalRegistros > 0) {
      plano[modalidade] = resposta.totalRegistros;
    }
  }

  const totalRegistros = Object.values(plano).reduce((a, b) => a + b, 0);

  await database.query({
    text: "UPDATE coletas SET plano = $2, total_registros = $3 WHERE id = $1;",
    values: [registro.id, JSON.stringify(plano), totalRegistros],
  });

  return { ...registro, plano, total_registros: totalRegistros };
}

// Percorre as modalidades do plano, da `modalidade` e `paginaInicial` em
// diante, com o mesmo tempo de lote e o mesmo limite de páginas para todas.
// Devolve o resumo no formato do percorrerPaginas, com proximaModalidade.
async function percorrerModalidades(
  registro,
  { modalidade, paginaInicial = 1, limiteDePaginas = Infinity, ...opcoes },
) {
  const {
    pausaMs,
    esperar,
    agora = Date.now,
    inicio = agora(),
    tempoMaximoMs = TEMPO_MAXIMO_DO_LOTE_MS,
  } = opcoes;

  const comRegistros = MODALIDADES.filter(
    (codigo) => (registro.plano[codigo] ?? 0) > 0,
  );
  const aPercorrer = comRegistros.filter(
    (codigo) => modalidade === undefined || codigo >= modalidade,
  );

  const resumo = {
    totalPaginas: null,
    paginasColetadas: 0,
    paginasComErro: [],
    interrompida: false,
    proximaModalidade: null,
    proximaPagina: null,
  };

  for (const [indice, codigo] of aPercorrer.entries()) {
    const primeiraPagina =
      indice === 0 && codigo === modalidade ? paginaInicial : 1;

    // A primeira modalidade do lote sempre começa; as outras, só se ainda
    // houver tempo e páginas.
    if (indice > 0) {
      if (
        agora() - inicio >= tempoMaximoMs ||
        resumo.paginasColetadas + resumo.paginasComErro.length >=
          limiteDePaginas
      ) {
        resumo.proximaModalidade = codigo;
        resumo.proximaPagina = 1;
        break;
      }

      await esperar(pausaMs);
    }

    const daModalidade = await percorrerPaginas({
      ...opcoes,
      buscarPagina: (pagina) =>
        pncp.buscarAtualizadas({
          dataInicial: registro.data_inicial,
          dataFinal: registro.data_final,
          modalidade: codigo,
          pagina,
          tamanhoPagina: TAMANHO_MAXIMO_DE_PAGINA,
        }),
      paginaInicial: primeiraPagina,
      limiteDePaginas:
        limiteDePaginas -
        resumo.paginasColetadas -
        resumo.paginasComErro.length,
      inicio,
    });

    resumo.paginasColetadas += daModalidade.paginasColetadas;
    resumo.paginasComErro.push(
      ...daModalidade.paginasComErro.map((erro) => ({
        modalidade: codigo,
        ...erro,
      })),
    );

    if (daModalidade.interrompida) {
      resumo.interrompida = true;
      break;
    }

    if (daModalidade.proximaPagina !== null) {
      resumo.proximaModalidade = codigo;
      resumo.proximaPagina = daModalidade.proximaPagina;
      break;
    }
  }

  return resumo;
}

// Faz a coleta e registra a execução na tabela coletas. Dois modos:
// - "completa": percorre todas as páginas de propostas abertas do PNCP.
// - "incremental": só o que o PNCP atualizou desde a última coleta
//   terminada (ver janelaIncremental), modalidade por modalidade. Antes de
//   começar, conta quantos registros cada modalidade tem (o plano). Guarda
//   só o que ainda está aberto para proposta, ou o que já estava no banco
//   (prazo mudado, edital corrigido); o resto conta como ignorado.
//
// Aceita as mesmas opções de coletarPropostasAbertas, mais `hoje` (o dia da
// janela incremental).
//
// A coleta inteira demora mais do que uma requisição pode durar, então ela
// pode ser feita em lotes: cada chamada devolve coleta_id, proxima_pagina e,
// na incremental, proxima_modalidade. A chamada seguinte passa esses valores
// em coletaId, paginaInicial e modalidade, e é somada ao mesmo registro (com
// o mesmo modo e a mesma janela).
//
// Dos editais novos ou atualizados, busca também os itens e os arquivos, com
// a mesma pausa e a mesma repetição das páginas. Os inalterados não são
// buscados de novo.
//
// Um edital que não salva, ou cujos itens não vêm, conta como erro e a coleta
// segue. Devolve os números deste lote, ou null quando o coletaId não existe.
// A incremental sem coleta anterior lança ErroSemColetaAnterior.
async function executar({
  coletaId,
  modo = "completa",
  modalidade,
  hoje = new Date(),
  ...opcoes
} = {}) {
  const inicio = Date.now();
  const {
    pausaMs = pausaPadrao(),
    esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
    esperar = esperarDeVerdade,
    agora = Date.now,
  } = opcoes;
  const medidas = novasMedidas();
  // O tempo do lote conta daqui: a contagem da incremental entra nele.
  const inicioDoLote = agora();

  let registro;

  if (coletaId) {
    registro = await buscarRegistro(coletaId);

    if (!registro) return null;
  } else {
    const janela =
      modo === "incremental"
        ? janelaIncremental(await inicioDaUltimaColetaTerminada(), hoje)
        : null;

    // A coleta é registrada já no começo: se ela for cortada no meio, fica a
    // linha sem finalizada_em como rastro.
    registro = await criarRegistro({ modo, janela });

    if (modo === "incremental") {
      registro = await planejar(registro, {
        pausaMs,
        esperar,
        esperaInicialMs,
        medidas,
      });
    }
  }

  const id = registro.id;
  const incremental = registro.modo === "incremental";

  const contagem = {
    novos: 0,
    atualizados: 0,
    inalterados: 0,
    obsoletos: 0,
    ignorados: 0,
    itens: 0,
    arquivos: 0,
  };
  // Atraso dos editais atualizados neste lote (ver atrasoEmSegundos).
  const atraso = { totalS: 0, maximoS: null };
  const editaisComErro = [];

  async function coletarDetalhes(pendente) {
    const salvos = await salvarDetalhes(pendente, {
      pausaMs,
      esperaInicialMs,
      esperar,
      medidas,
    });

    contagem.itens += salvos.itens;
    contagem.arquivos += salvos.arquivos;
  }

  // Na incremental, fica só o que está aberto para proposta ou já está no
  // banco. Edital sem prazo de proposta (dispensa, inexigibilidade) não
  // entra: a listagem de propostas abertas também não o traz.
  async function quaisInteressam(itensPncp) {
    if (!incremental) return itensPncp;

    const jaNoBanco = await edital.existentes(
      itensPncp.map((itemPncp) => itemPncp.numeroControlePNCP ?? null),
    );

    const interessam = itensPncp.filter((itemPncp) => {
      if (jaNoBanco.has(itemPncp.numeroControlePNCP)) return true;

      const prazo = edital.situacaoDoPrazo(edital.converter(itemPncp), hoje);

      return prazo === "aberto" || prazo === "fecha_hoje";
    });

    contagem.ignorados += itensPncp.length - interessam.length;

    return interessam;
  }

  async function aoReceberPagina(itensDaPagina, pagina) {
    const itensPncp = await quaisInteressam(itensDaPagina);

    for (const itemPncp of itensPncp) {
      try {
        const resultado = await edital.salvar(itemPncp);

        contagem[CONTADOR_DO_RESULTADO[resultado]]++;

        if (resultado === "atualizado") {
          const segundos = atrasoEmSegundos(itemPncp);

          if (segundos !== null) {
            atraso.totalS += segundos;
            atraso.maximoS = Math.max(atraso.maximoS ?? 0, segundos);
          }
        }
      } catch (erro) {
        editaisComErro.push({
          pagina,
          numeroControlePNCP: itemPncp.numeroControlePNCP ?? null,
          erro: erro.message,
        });
      }
    }

    const pendentes = await edital.pendentesDeDetalhes(
      itensPncp.map((itemPncp) => itemPncp.numeroControlePNCP ?? null),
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
  }

  const resumo = incremental
    ? await percorrerModalidades(registro, {
        ...opcoes,
        // Já com os padrões: a pausa entre modalidades usa os dois.
        pausaMs,
        esperar,
        esperaInicialMs,
        inicio: inicioDoLote,
        modalidade,
        medidas,
        aoReceberPagina,
      })
    : await coletarPropostasAbertas({
        dataFinal: dataFinalPadrao(),
        ...opcoes,
        inicio: inicioDoLote,
        medidas,
        aoReceberPagina,
      });

  // A coleta só coleta e organiza: a IA entra quando alguém busca um CNPJ
  // (models/resumo.js, resumirEditais).
  const detalhesDosErros = [...resumo.paginasComErro, ...editaisComErro];
  const terminou = resumo.proximaPagina === null;

  const resultado = {
    modo: registro.modo,
    ...contagem,
    erros: detalhesDosErros.length,
    duracao_ms: Date.now() - inicio,
    coleta_id: id,
    proxima_modalidade: incremental ? resumo.proximaModalidade : null,
    proxima_pagina: resumo.proximaPagina,
    interrompida: resumo.interrompida,
    total_registros: registro.total_registros,
    obsoletos: contagem.obsoletos,
    atraso_total_s: atraso.totalS,
    atraso_maximo_s: atraso.maximoS,
    // Só na completa terminada: ver marcarSumidos, mais abaixo.
    sumidos: null,
    chamadas: medidas.chamadas,
    recusas_429: medidas.recusas429,
    tempos_esgotados: medidas.temposEsgotados,
  };

  // Soma este lote ao que os lotes anteriores já registraram. A coleta só
  // ganha finalizada_em quando não há próxima página.
  const somada = await database.query({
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
          arquivos = arquivos + $13,
          ignorados = ignorados + $14,
          chamadas = chamadas + $15,
          recusas_429 = recusas_429 + $16,
          tempos_esgotados = tempos_esgotados + $17,
          obsoletos = obsoletos + $18,
          atraso_total_s = atraso_total_s + $19,
          -- GREATEST ignora null: vale o maior entre os lotes.
          atraso_maximo_s = GREATEST(atraso_maximo_s, $20)
      WHERE id = $1
      RETURNING iniciada_em, erros;
    `,
    values: [
      id,
      terminou,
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
      resultado.ignorados,
      resultado.chamadas,
      resultado.recusas_429,
      resultado.tempos_esgotados,
      resultado.obsoletos,
      resultado.atraso_total_s,
      resultado.atraso_maximo_s,
    ],
  });

  // A incremental que terminou sem nenhum erro, em nenhum lote, viu tudo o
  // que o PNCP mudou na janela dela: o edital conferido desde o começo da
  // janela que não veio nela continua como estava, e fica conferido até o
  // início desta coleta. O conferido antes da janela não: o PNCP pode tê-lo
  // mudado antes de a janela começar.
  // O que sumiu da listagem de abertos (ver marcarSumidos) também não: o
  // PNCP não o mostra como aberto, a revalidação é que confere.
  // A completa não renova em bloco: o que saiu da listagem de abertos não
  // está mais aberto para o PNCP, e só os que vieram nela foram conferidos
  // (edital.salvar).
  const { iniciada_em: iniciadaEm, erros: errosDaColeta } = somada.rows[0];
  const integra = terminou && !resumo.interrompida && errosDaColeta === 0;

  if (incremental && integra) {
    await database.query({
      text: `
        UPDATE conferencias
        SET conferido_em = $1
        WHERE conferido_em < $1
          AND sumiu_da_listagem_em IS NULL
          -- Começo do primeiro dia da janela, em Brasília.
          AND conferido_em >= (
            to_date($2, 'YYYYMMDD')::timestamp AT TIME ZONE 'America/Sao_Paulo'
          );
      `,
      values: [iniciadaEm, registro.data_inicial],
    });
  }

  // A completa íntegra viu a listagem de abertos inteira: o edital aberto que
  // não veio nela sumiu. Na que teve página com erro ou foi interrompida, o
  // sumiço pode ser só a página que não veio: sumidos fica null.
  if (!incremental && integra) {
    resultado.sumidos = await edital.marcarSumidos({
      desde: iniciadaEm,
      ate: dataFinalPadrao(),
    });

    await database.query({
      text: "UPDATE coletas SET sumidos = $2 WHERE id = $1;",
      values: [id, resultado.sumidos],
    });
  }

  // A qualidade do feed medida ao fim de cada execução (issue #6), gravada
  // na linha da coleta. Tardio para não carregar o filtro na coleta.
  if (terminou) {
    const monitoramento = require("./monitoramento.js");

    await monitoramento.registrarNaColeta(id);
  }

  return resultado;
}

// A coleta mais recente, do jeito que o /api/v1/status mostra, ou null se
// nenhuma rodou ainda.
async function ultima() {
  const resultado = await database.query(`
    SELECT *,
      -- O pg leria date como meia-noite no fuso do servidor.
      to_char(data_inicial, 'YYYY-MM-DD') AS data_inicial,
      to_char(data_final, 'YYYY-MM-DD') AS data_final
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
    modo: coleta.modo,
    // Só na incremental: a janela de atualização pedida ao PNCP e quantos
    // registros ela tinha (o tamanho do trabalho, contado antes).
    dataInicial: coleta.data_inicial,
    dataFinal: coleta.data_final,
    totalRegistros: coleta.total_registros,
    ignorados: coleta.ignorados,
    // Como o PNCP se comportou: chamadas feitas (com as repetições),
    // recusadas por excesso (429) e cortadas por demora.
    chamadas: coleta.chamadas,
    recusas429: coleta.recusas_429,
    temposEsgotados: coleta.tempos_esgotados,
    // Reconciliação: versões mais velhas que não sobrescreveram as do banco,
    // editais que sumiram da listagem (null se a coleta não foi íntegra) e
    // o atraso entre o PNCP atualizar e a coleta trazer a mudança.
    obsoletos: coleta.obsoletos,
    sumidos: coleta.sumidos,
    atrasoMedioS:
      coleta.atualizados > 0
        ? Math.round(Number(coleta.atraso_total_s) / coleta.atualizados)
        : null,
    atrasoMaximoS: coleta.atraso_maximo_s,
    msPorPagina:
      coleta.paginas_coletadas > 0 && coleta.duracao_ms !== null
        ? Math.round(coleta.duracao_ms / coleta.paginas_coletadas)
        : null,
  };
}

// A situação mudou a ponto de mudar se o edital aceita proposta: outra
// situação no PNCP (suspensa, revogada, anulada...) ou o prazo passou de
// aberto para encerrado, ou o contrário.
function mudouDeSituacao(antes, depois) {
  if (!antes || !depois) return false;

  const abertoAntes = antes.prazo !== "encerrado";
  const abertoDepois = depois.prazo !== "encerrado";

  return (
    antes.situacaoCompraId !== depois.situacaoCompraId ||
    abertoAntes !== abertoDepois
  );
}

// Revalida o estoque: consulta no PNCP, um por um, os editais abertos no
// banco que sumiram da listagem de abertos ou não foram conferidos nas
// últimas `horas` (ver edital.candidatosARevalidacao), salva de novo e busca
// itens e arquivos quando o PNCP mudou. Edital que o PNCP não acha (404)
// conta como ausente e não muda o banco.
//
// Cada execução fica registrada na tabela revalidacoes, com quantos editais
// mudaram de situação (ver mudouDeSituacao) e o que mudou em cada um.
async function revalidarEstoque({
  limite = 50,
  horas,
  pausaMs = pausaPadrao(),
  esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
  esperar = esperarDeVerdade,
} = {}) {
  const filtro = require("./filtro.js");
  const horasDeGarantia = horas ?? filtro.HORAS_DE_GARANTIA;

  const registro = await database.query(
    "INSERT INTO revalidacoes DEFAULT VALUES RETURNING id;",
  );
  const id = registro.rows[0].id;

  const candidatos = await edital.candidatosARevalidacao({
    limite,
    horas: horasDeGarantia,
  });

  const contagem = {
    candidatos: candidatos.length,
    atualizados: 0,
    inalterados: 0,
    obsoletos: 0,
    ausentes: 0,
    erros: 0,
    mudaram_de_situacao: 0,
    itens: 0,
    arquivos: 0,
  };
  const mudancas = [];
  const detalhesDosErros = [];
  const medidas = novasMedidas();
  const repeticao = { esperaInicialMs, esperar, medidas };

  for (const candidato of candidatos) {
    const { numeroControlePNCP, orgaoCnpj, anoCompra, sequencialCompra } =
      candidato;
    const contratacao = {
      cnpj: orgaoCnpj,
      ano: anoCompra,
      sequencial: sequencialCompra,
    };

    try {
      await esperar(pausaMs);

      const compra = await comRepeticao(
        () => pncp.buscarCompra(contratacao),
        repeticao,
      );

      if (!compra) {
        contagem.ausentes++;
        continue;
      }

      const antes = await edital.situacaoAtual(numeroControlePNCP);
      const resultado = await edital.salvar(compra);
      contagem[CONTADOR_DO_RESULTADO[resultado]]++;

      const depois = await edital.situacaoAtual(numeroControlePNCP);

      if (mudouDeSituacao(antes, depois)) {
        contagem.mudaram_de_situacao++;
        mudancas.push({ numeroControlePNCP, de: antes, para: depois });
      }

      if (resultado === "atualizado") {
        const salvos = await salvarDetalhes(
          { numeroControlePNCP, contratacao },
          { pausaMs, ...repeticao },
        );

        contagem.itens += salvos.itens;
        contagem.arquivos += salvos.arquivos;

        await ramo.classificarEdital(numeroControlePNCP);
      }
    } catch (erro) {
      contagem.erros++;
      detalhesDosErros.push({
        numeroControlePNCP,
        erro: erro.message,
      });
    }
  }

  const restantes = await edital.contarAbertosSemGarantia(horasDeGarantia);

  await database.query({
    text: `
      UPDATE revalidacoes
      SET finalizada_em = now(),
          candidatos = $2,
          atualizados = $3,
          inalterados = $4,
          obsoletos = $5,
          ausentes = $6,
          erros = $7,
          mudaram_de_situacao = $8,
          detalhes = $9,
          chamadas = $10,
          recusas_429 = $11,
          tempos_esgotados = $12
      WHERE id = $1;
    `,
    values: [
      id,
      contagem.candidatos,
      contagem.atualizados,
      contagem.inalterados,
      contagem.obsoletos,
      contagem.ausentes,
      contagem.erros,
      contagem.mudaram_de_situacao,
      JSON.stringify({ mudancas, erros: detalhesDosErros }),
      medidas.chamadas,
      medidas.recusas429,
      medidas.temposEsgotados,
    ],
  });

  return {
    modo: "revalidacao",
    revalidacao_id: id,
    ...contagem,
    restantes,
    chamadas: medidas.chamadas,
    recusas_429: medidas.recusas429,
    tempos_esgotados: medidas.temposEsgotados,
    mudancas,
    detalhes_dos_erros: detalhesDosErros,
  };
}

// A revalidação mais recente, do jeito que o /api/v1/status mostra, ou null
// se nenhuma rodou ainda.
async function ultimaRevalidacao() {
  const resultado = await database.query(`
    SELECT * FROM revalidacoes ORDER BY iniciada_em DESC LIMIT 1;
  `);

  const linha = resultado.rows[0];

  if (!linha) return null;

  return {
    iniciadaEm: linha.iniciada_em,
    finalizadaEm: linha.finalizada_em,
    candidatos: linha.candidatos,
    atualizados: linha.atualizados,
    inalterados: linha.inalterados,
    obsoletos: linha.obsoletos,
    ausentes: linha.ausentes,
    erros: linha.erros,
    mudaramDeSituacao: linha.mudaram_de_situacao,
  };
}

exports.coletarPropostasAbertas = coletarPropostasAbertas;
exports.executar = executar;
exports.revalidarEstoque = revalidarEstoque;
exports.ultimaRevalidacao = ultimaRevalidacao;
exports.janelaIncremental = janelaIncremental;
exports.ErroSemColetaAnterior = ErroSemColetaAnterior;
exports.MODALIDADES = MODALIDADES;
exports.ultima = ultima;
