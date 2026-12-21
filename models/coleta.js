const database = require("../infra/database.js");
const pncp = require("../infra/pncp.js");
const catalogo = require("./catalogo.js");
const edital = require("./edital.js");

// Máximo aceito pelo PNCP em /contratacoes/proposta: a especificação da API
// (https://pncp.gov.br/api/consulta/v3/api-docs) define tamanhoPagina entre
// 10 e 50, e pedir 51 devolve 400 "Tamanho de página inválido".
const TAMANHO_MAXIMO_DE_PAGINA = 50;

// Tempo de um lote. Passado esse tempo, o lote termina a página em que está
// e para, devolvendo proximaPagina. Uma requisição de mais de 5 minutos é
// cortada pelo fetch do Node (e pela hospedagem), e uma página com muitos
// editais novos leva mais de 1 minuto: 2 minutos deixam folga.
const TEMPO_MAXIMO_DO_LOTE_MS = 2 * 60 * 1000;

// Salvar um edital abre transação e conexão próprias; em série, uma página
// de 50 levava cerca de 75 segundos e a completa passava do tempo do job.
// Em paralelo, com limite para não abrir conexões demais no banco.
const SALVAMENTOS_SIMULTANEOS = 8;

// Percorre todas as páginas de propostas abertas do PNCP e entrega os editais
// de cada uma para aoReceberPagina(editais, pagina).
//
// Opções:
// - dataFinal: filtro do PNCP, no formato "AAAAMMDD".
// - tamanhoPagina: editais por página (10 a 50).
// - cliente: cliente do PNCP já criado (opcional); se omitido, cria um com
//   pausaMs, esperaInicialMs, esperar e agora.
// - paginaInicial: página por onde começar, para continuar uma coleta feita
//   em lotes.
// - limiteDePaginas: quantas páginas coletar, no máximo, nesta chamada.
// - maximoDeFalhasSeguidas: desiste da coleta depois deste tanto de páginas
//   seguidas com erro, porque aí o problema não é de uma página só.
// - tempoMaximoMs: depois deste tempo não começa outra página. Pelo menos
//   uma página é sempre coletada.
// - esperar: função de espera do cliente do PNCP, trocada nos testes.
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
  const clientePncp = opcoes.cliente ?? pncp.criarCliente(opcoes);

  return percorrerPaginas({
    buscarPagina: (pagina) =>
      clientePncp.buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }),
    ...opcoes,
  });
}

// Percorre as páginas que buscarPagina(pagina) traz do PNCP, com os limites
// descritos em coletarPropostasAbertas. Repetição, tratamento de 429, ritmo e
// métricas ficam encapsulados no cliente do PNCP. Também aceita:
// - inicio: quando o lote começou (padrão: agora), para o tempo do lote
//   valer para várias chamadas seguidas.
async function percorrerPaginas({
  buscarPagina,
  paginaInicial = 1,
  limiteDePaginas = Infinity,
  maximoDeFalhasSeguidas = 5,
  tempoMaximoMs = TEMPO_MAXIMO_DO_LOTE_MS,
  aoReceberPagina = async () => {},
  agora = Date.now,
  inicio = agora(),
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

    if (pagina > paginaInicial && agora() - inicio >= tempoMaximoMs) break;

    try {
      const resposta = await buscarPagina(pagina);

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

  // Segunda passagem nas páginas que falharam: o erro gravado derruba a
  // íntegra da rodada inteira, e o PNCP costuma responder minutos depois.
  // Se falhar de novo, o erro continua gravado.
  if (!resumo.interrompida) {
    for (const falha of [...resumo.paginasComErro]) {
      if (agora() - inicio >= tempoMaximoMs) break;
      try {
        const resposta = await buscarPagina(falha.pagina);
        resumo.totalPaginas = resposta.totalPaginas ?? 0;
        await aoReceberPagina(resposta.data, falha.pagina);
        resumo.paginasColetadas++;
        resumo.totalEditais += resposta.data.length;
        resumo.paginasComErro.splice(resumo.paginasComErro.indexOf(falha), 1);
      } catch {
        // Continua com o erro gravado; a próxima rodada tenta de novo.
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

// Busca no PNCP e hidrata atomicamente itens (e arquivos, quando solicitados),
// ramos em memória, busca textual e carimbos de coleta. Quando `buscarArquivos`
// é false, adia a busca de arquivos (arquivos_coletados_em permanece nulo).
async function salvarDetalhes(
  { numeroControlePNCP, contratacao, buscarArquivos = true },
  clientePncp,
) {
  if (!buscarArquivos) {
    const itens = await clientePncp.buscarItens(contratacao);

    return edital.hidratarDetalhes(numeroControlePNCP, { itens });
  }

  const [itensResultado, arquivosResultado] = await Promise.allSettled([
    clientePncp.buscarItens(contratacao),
    clientePncp.buscarArquivos(contratacao),
  ]);

  if (itensResultado.status === "rejected") throw itensResultado.reason;
  if (arquivosResultado.status === "rejected") throw arquivosResultado.reason;

  return edital.hidratarDetalhes(numeroControlePNCP, {
    itens: itensResultado.value,
    arquivos: arquivosResultado.value,
  });
}

// Códigos de modalidade do PNCP. A consulta por data de atualização exige a
// modalidade, então a coleta incremental pergunta uma por uma.
const MODALIDADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

// A contagem só precisa do totalRegistros: pede a menor página aceita.
const TAMANHO_DA_PAGINA_DE_CONTAGEM = 10;

// Não há coleta terminada que sirva à incremental de ponto de partida:
// nenhuma, ou só uma antiga demais (ver IDADE_MAXIMA_DO_PONTO_DE_PARTIDA_MS).
// Quem chama faz a completa no lugar.
class ErroSemColetaAnterior extends Error {
  constructor(
    mensagem = "Não há coleta terminada para servir de ponto de partida. Faça antes uma coleta completa.",
  ) {
    super(mensagem);

    this.name = "ErroSemColetaAnterior";
  }
}

// Idade máxima da coleta que serve de ponto de partida. Com a janela de mais
// dias, a incremental passa de mil páginas, não cabe numa rodada, não termina
// e por isso não vira o novo ponto de partida: a janela seguinte só cresce. A
// completa percorre só o que está aberto e desfaz o ciclo.
const IDADE_MAXIMA_DO_PONTO_DE_PARTIDA_MS = 2 * 24 * 60 * 60 * 1000;

function diaDoPncp(data) {
  return FORMATO_DO_DIA_EM_BRASILIA.format(data).replaceAll("-", "");
}

// A janela da coleta incremental, em dias de Brasília ("AAAAMMDD"): do dia em
// que a última coleta terminada começou até hoje. Começar pelo início da
// anterior, e não pelo fim, cobre o que mudou enquanto ela rodava; o que vier
// repetido conta como inalterado.
function janelaIncremental(inicioDaUltimaColeta, hoje = new Date()) {
  if (!inicioDaUltimaColeta) throw new ErroSemColetaAnterior();

  const idadeMs = hoje.getTime() - new Date(inicioDaUltimaColeta).getTime();

  if (idadeMs > IDADE_MAXIMA_DO_PONTO_DE_PARTIDA_MS) {
    const dias = Math.floor(idadeMs / (24 * 60 * 60 * 1000));

    throw new ErroSemColetaAnterior(
      `A última coleta terminada começou há ${dias} dias: a incremental ficaria grande demais. Faça uma coleta completa.`,
    );
  }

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

// A completa mais recente que ficou pela metade (cortada no limite de tempo
// da rodada, sem finalizada_em), de onde a chamada sem `proximo` continua:
// com o PNCP lento, a completa não cabe numa rodada e, recomeçando sempre da
// página 1, nunca terminaria. A de mais de 2 dias não serve: começa outra.
//
// A página seguinte sai do que os lotes já somaram. A completa percorre as
// páginas em ordem, desde a 1, e cada uma ou foi coletada ou deixou um erro
// de página (sem numeroControlePNCP, que é o erro de edital). Um lote
// repetido conta duas vezes e pode pular páginas: elas ficam sem conferência
// até a próxima completa, e o sumiço que isso marque só adianta a
// revalidação (edital.marcarSumidos).
async function completaPelaMetade() {
  const resultado = await database.query({
    text: `
      SELECT id,
        paginas_coletadas + (
          SELECT count(*)
          FROM jsonb_array_elements(detalhes_dos_erros) AS erro
          WHERE NOT erro ? 'numeroControlePNCP'
        ) + 1 AS pagina
      FROM coletas
      WHERE modo = 'completa'
        AND finalizada_em IS NULL
        AND iniciada_em > now() - $1 * interval '1 millisecond'
      ORDER BY iniciada_em DESC
      LIMIT 1;
    `,
    values: [IDADE_MAXIMA_DO_PONTO_DE_PARTIDA_MS],
  });

  const linha = resultado.rows[0];

  return linha ? { coletaId: linha.id, pagina: Number(linha.pagina) } : null;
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
//
// Uma modalidade que falha na contagem fica fora do plano e o erro vai em
// errosDoPlano, para o executar gravar em detalhes_dos_erros: sem isso, uma
// modalidade só derrubava a incremental inteira sem deixar rastro, e a
// rodada ficava aberta para sempre. Com o erro gravado, a coleta não fica
// íntegra, não serve de ponto de partida e a janela seguinte cobre o mesmo
// período de novo, modalidade que falhou incluída.
async function planejar(registro, clientePncp) {
  const plano = {};
  const errosDoPlano = [];

  for (const modalidade of MODALIDADES) {
    try {
      const resposta = await clientePncp.buscarAtualizadas({
        dataInicial: registro.data_inicial,
        dataFinal: registro.data_final,
        modalidade,
        pagina: 1,
        tamanhoPagina: TAMANHO_DA_PAGINA_DE_CONTAGEM,
      });

      if (resposta.totalRegistros > 0) {
        plano[modalidade] = resposta.totalRegistros;
      }
    } catch (erro) {
      errosDoPlano.push({ modalidade, erro: erro.message });
    }
  }

  const totalRegistros = Object.values(plano).reduce((a, b) => a + b, 0);

  await database.query({
    text: "UPDATE coletas SET plano = $2, total_registros = $3 WHERE id = $1;",
    values: [registro.id, JSON.stringify(plano), totalRegistros],
  });

  return { ...registro, plano, total_registros: totalRegistros, errosDoPlano };
}

function paginasEstimadas(plano, modalidades) {
  return modalidades.reduce(
    (soma, codigo) =>
      soma + Math.ceil((plano[codigo] ?? 0) / TAMANHO_MAXIMO_DE_PAGINA),
    0,
  );
}

// Percorre as modalidades do plano, da `modalidade` e `paginaInicial` em
// diante, com o mesmo tempo de lote e o mesmo limite de páginas para todas.
// Devolve o resumo no formato do percorrerPaginas, com proximaModalidade e
// paginasRestantes.
async function percorrerModalidades(
  registro,
  {
    modalidade,
    paginaInicial = 1,
    limiteDePaginas = Infinity,
    cliente,
    ...opcoes
  },
) {
  const {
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
    paginasRestantes: 0,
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
        resumo.paginasRestantes = paginasEstimadas(
          registro.plano,
          aPercorrer.slice(indice),
        );
        break;
      }
    }

    const daModalidade = await percorrerPaginas({
      ...opcoes,
      buscarPagina: (pagina) =>
        cliente.buscarAtualizadas({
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
      resumo.paginasRestantes = null;
      break;
    }

    if (daModalidade.proximaPagina !== null) {
      const restantesNaModalidade =
        daModalidade.totalPaginas !== null
          ? Math.max(
              daModalidade.totalPaginas - daModalidade.proximaPagina + 1,
              1,
            )
          : Math.max(
              Math.ceil(
                (registro.plano[codigo] ?? 0) / TAMANHO_MAXIMO_DE_PAGINA,
              ) -
                daModalidade.proximaPagina +
                1,
              1,
            );

      resumo.proximaModalidade = codigo;
      resumo.proximaPagina = daModalidade.proximaPagina;
      resumo.paginasRestantes =
        restantesNaModalidade +
        paginasEstimadas(registro.plano, aPercorrer.slice(indice + 1));
      break;
    }
  }

  return resumo;
}

function restantesDaCompleta(resumo) {
  if (resumo.interrompida) return null;
  if (resumo.proximaPagina === null) return 0;
  if (resumo.totalPaginas === null) return null;

  return Math.max(resumo.totalPaginas - resumo.proximaPagina + 1, 0);
}

// Faz a Onda 1 de presença e registra a execução na tabela coletas. Dois modos:
// - "completa": percorre rapidamente todas as páginas de propostas abertas do
//   PNCP sem buscar itens e arquivos por edital, grava cabeçalhos, renova a
//   conferência (Garantia de 3 horas), classifica ramos preliminares pelo
//   objeto em memória e marca editais sumidos quando íntegra.
// - "incremental": só o que o PNCP atualizou desde a última coleta
//   terminada (ver janelaIncremental), modalidade por modalidade, também sem
//   buscar itens e arquivos inline. Antes de começar, conta quantos registros
//   cada modalidade tem (o plano). Guarda só o que ainda está aberto para
//   proposta, ou o que já estava no banco (prazo mudado, edital corrigido); o
//   resto conta como ignorado.
//
// A hidratação de itens e arquivos ocorre separadamente na Onda 2
// (hidratarDetalhesPendentes, modo "detalhes").
//
// Aceita as mesmas opções de coletarPropostasAbertas, mais `hoje` (o dia da
// janela incremental).
//
// A coleta inteira demora mais do que uma requisição pode durar, então ela
// pode ser feita em lotes: cada chamada devolve `proximo` e `restantes`.
// A chamada seguinte passa `proximo` (e o limite desejado) e é somada ao
// mesmo registro (com o mesmo modo e a mesma janela).
//
// Um edital que não salva conta como erro e a coleta segue. Devolve os números
// deste lote, ou null quando o registro apontado por `proximo` não existe (ou
// é de outro modo). A incremental sem coleta anterior, ou com ela antiga
// demais, lança ErroSemColetaAnterior.
async function executar({
  modo = "completa",
  limite,
  proximo,
  hoje = new Date(),
  ...opcoes
} = {}) {
  const inicio = Date.now();
  const { agora = Date.now } = opcoes;
  const clientePncp = opcoes.cliente ?? pncp.criarCliente(opcoes);
  // O tempo do lote conta daqui: a contagem da incremental entra nele.
  const inicioDoLote = agora();

  if (!proximo && modo === "completa" && opcoes.paginaInicial === undefined) {
    proximo = await completaPelaMetade();
  }

  const coletaId = proximo?.coletaId;
  const paginaInicial = proximo?.pagina ?? opcoes.paginaInicial;
  const modalidade = proximo?.modalidade;
  const limiteDePaginas = limite ?? opcoes.limiteDePaginas;

  let registro;
  // Erros da contagem por modalidade (ver planejar): só no primeiro lote da
  // incremental, somados aos erros do lote em detalhes_dos_erros.
  let errosDoPlano = [];

  if (coletaId) {
    registro = await buscarRegistro(coletaId);

    if (!registro || registro.modo !== modo) return null;
  } else {
    const janela =
      modo === "incremental"
        ? janelaIncremental(await inicioDaUltimaColetaTerminada(), hoje)
        : null;

    // A coleta é registrada já no começo: se ela for cortada no meio, fica a
    // linha sem finalizada_em como rastro.
    registro = await criarRegistro({ modo, janela });

    if (modo === "incremental") {
      registro = await planejar(registro, clientePncp);
      errosDoPlano = registro.errosDoPlano;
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

    const salvarUm = async (itemPncp) => {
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
    };

    let proximoIndice = 0;

    async function salvarProximos() {
      while (proximoIndice < itensPncp.length) {
        await salvarUm(itensPncp[proximoIndice++]);
      }
    }

    await Promise.all(
      Array.from(
        { length: Math.min(SALVAMENTOS_SIMULTANEOS, itensPncp.length) },
        () => salvarProximos(),
      ),
    );
  }

  const resumo = incremental
    ? await percorrerModalidades(registro, {
        ...opcoes,
        cliente: clientePncp,
        inicio: inicioDoLote,
        modalidade,
        paginaInicial,
        limiteDePaginas,
        aoReceberPagina,
      })
    : await coletarPropostasAbertas({
        dataFinal: dataFinalPadrao(),
        ...opcoes,
        cliente: clientePncp,
        inicio: inicioDoLote,
        paginaInicial,
        limiteDePaginas,
        aoReceberPagina,
      });

  // A coleta só coleta e organiza: a IA entra quando alguém busca um CNPJ
  // (models/resumo.js, resumirEditais).
  const detalhesDosErros = [
    ...errosDoPlano,
    ...resumo.paginasComErro,
    ...editaisComErro,
  ];
  // Várias páginas seguidas com erro param esta rodada, mas não fecham a
  // completa: a linha segue sem finalizada_em e a próxima continua de onde
  // parou (completaPelaMetade). Fechar aqui faria a rodada seguinte
  // recomeçar da página 1, e com o PNCP lento a completa nunca terminaria.
  // A incremental interrompida fecha: não há página de onde retomar.
  const deixaAberta = resumo.interrompida && !incremental;
  const terminou = resumo.proximaPagina === null && !deixaAberta;
  const medidas = clientePncp.medidas();
  const proximoLote =
    terminou || deixaAberta
      ? null
      : incremental
        ? {
            coletaId: id,
            modalidade: resumo.proximaModalidade,
            pagina: resumo.proximaPagina,
          }
        : { coletaId: id, pagina: resumo.proximaPagina };
  const restantes = incremental
    ? resumo.paginasRestantes
    : restantesDaCompleta(resumo);

  const resultado = {
    modo: registro.modo,
    ...contagem,
    erros: detalhesDosErros.length,
    duracao_ms: Date.now() - inicio,
    coleta_id: id,
    proximo: proximoLote,
    restantes,
    interrompida: resumo.interrompida,
    total_registros: registro.total_registros,
    obsoletos: contagem.obsoletos,
    atraso_total_s: atraso.totalS,
    atraso_maximo_s: atraso.maximoS,
    // Só na completa terminada: ver marcarSumidos, mais abaixo.
    sumidos: null,
    ...medidas,
  };

  // Soma este lote ao que os lotes anteriores já registraram. A coleta só
  // ganha finalizada_em quando não há próxima página. A completa
  // interrompida fica aberta para a rodada seguinte continuar.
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
  proximo,
  ...opcoes
} = {}) {
  const filtro = require("./filtro.js");
  const horasSolicitadas = horas ?? proximo?.horas;
  const horasDeGarantia = horasSolicitadas ?? filtro.HORAS_DE_GARANTIA;
  const clientePncp = opcoes.cliente ?? pncp.criarCliente(opcoes);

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

  for (const candidato of candidatos) {
    const { numeroControlePNCP, orgaoCnpj, anoCompra, sequencialCompra } =
      candidato;
    const contratacao = {
      cnpj: orgaoCnpj,
      ano: anoCompra,
      sequencial: sequencialCompra,
    };

    try {
      const compra = await clientePncp.buscarCompra(contratacao);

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
          clientePncp,
        );

        contagem.itens += salvos.itens;
        contagem.arquivos += salvos.arquivos;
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
  const medidas = clientePncp.medidas();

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
      medidas.recusas_429,
      medidas.tempos_esgotados,
    ],
  });

  const revalidados =
    contagem.atualizados + contagem.inalterados + contagem.obsoletos;
  const proximoLote =
    restantes > 0 && revalidados > 0
      ? horasSolicitadas !== undefined
        ? { continuar: true, horas: horasSolicitadas }
        : { continuar: true }
      : null;

  return {
    modo: "revalidacao",
    revalidacao_id: id,
    ...contagem,
    proximo: proximoLote,
    restantes,
    ...medidas,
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

// Onda 2 da Leitura: drena em lotes a fila priorizada de editais elegíveis
// ainda sem itens coletados (catalogo.filaDeDetalhes), ignorando editais
// condenados pelo cabeçalho ou com ato da compra ativo. Busca arquivos
// imediatamente nos pregões do Compras.gov.br e na fila prioritária; nos
// demais, adia a busca de arquivos até a hidratação sob demanda no detalhe.
async function hidratarDetalhesPendentes({
  limite = 25,
  tempoMaximoMs = TEMPO_MAXIMO_DO_LOTE_MS,
  ...opcoes
} = {}) {
  const inicio = Date.now();
  const { agora = Date.now } = opcoes;
  const inicioDoLote = agora();
  const clientePncp = opcoes.cliente ?? pncp.criarCliente(opcoes);
  const candidatos = await catalogo.filaDeDetalhes({ limite });

  const contagem = {
    candidatos: 0,
    hidratados: 0,
    prioritarios: 0,
    itens: 0,
    arquivos: 0,
    arquivos_adiados: 0,
  };
  const detalhesDosErros = [];

  for (const [indice, candidato] of candidatos.entries()) {
    if (indice > 0 && agora() - inicioDoLote >= tempoMaximoMs) break;

    contagem.candidatos++;

    try {
      const salvos = await salvarDetalhes(candidato, clientePncp);

      contagem.hidratados++;
      contagem.itens += salvos.itens;
      contagem.arquivos += salvos.arquivos;

      if (candidato.prioritario) contagem.prioritarios++;
      if (!candidato.buscarArquivos) contagem.arquivos_adiados++;
    } catch (erro) {
      detalhesDosErros.push({
        numeroControlePNCP: candidato.numeroControlePNCP,
        erro: `Itens e arquivos: ${erro.message}`,
      });
    }
  }

  const restantes =
    candidatos.length === 0 ? 0 : await catalogo.contarFilaDeDetalhes();
  const proximoLote =
    restantes > 0 && contagem.hidratados > 0 ? { continuar: true } : null;
  const medidas = clientePncp.medidas();

  return {
    modo: "detalhes",
    ...contagem,
    erros: detalhesDosErros.length,
    duracao_ms: Date.now() - inicio,
    proximo: proximoLote,
    restantes,
    ...medidas,
    detalhes_dos_erros: detalhesDosErros,
  };
}

exports.executar = executar;
exports.hidratarDetalhesPendentes = hidratarDetalhesPendentes;
exports.revalidarEstoque = revalidarEstoque;
exports.ultimaRevalidacao = ultimaRevalidacao;
exports.ErroSemColetaAnterior = ErroSemColetaAnterior;
exports.MODALIDADES = MODALIDADES;
exports.ultima = ultima;
