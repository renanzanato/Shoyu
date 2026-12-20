const URL_BASE = "https://www.pncp.gov.br/api/consulta/v1";

// Itens, arquivos e atas da compra ficam em outra API do PNCP, diferente da de
// consulta. Detalhes e medições em docs/pncp-itens-e-arquivos.md.
const URL_BASE_DAS_CONTRATACOES = "https://www.pncp.gov.br/api/pncp/v1";

// O PNCP às vezes trava sem responder. Sem limite, o fetch do Node espera até
// 5 minutos e o lote da coleta estoura o tempo da requisição.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 30_000;

// A consulta de contratos por órgão leva de 30 a 70 s no PNCP (medido em
// 20/11/2026), qualquer que seja o tamanho da página.
const TEMPO_MAXIMO_DOS_CONTRATOS_DO_ORGAO_MS = 120_000;

// Sem tamanhoPagina o PNCP devolve só 10 registros. Com 500, quase toda
// contratação vem inteira em uma chamada.
const TAMANHO_DA_PAGINA_DE_DETALHES = 500;

// Quantas vezes uma chamada que falhou de forma transitória é pedida de novo.
const REPETICOES_PADRAO = 3;
const ESPERA_INICIAL_PADRAO_MS = 1000;

// Espera antes da primeira repetição quando o PNCP recusa por excesso de
// chamadas (429). O bloqueio dura dezenas de segundos (cerca de 20 s medidos
// em 17/11/2026) e a API não costuma informar quanto esperar. Com as
// repetições fica 10 s, 20 s e 40 s: 70 s no total, cabendo num lote.
const ESPERA_INICIAL_DE_429_MS = 10_000;

// Listagens (/api/consulta/v1) e detalhes (/api/pncp/v1) residem em bases
// distintas do PNCP e têm ritmo, concorrência e resfriamento próprios.
const CONFIGURACAO_DAS_BASES = {
  consulta: {
    concorrenciaInicial: 1,
    concorrenciaMaxima: 3,
    pausaInicialMs: 500,
    pausaMinimaMs: 100,
    pausaMaximaMs: 10_000,
    latenciaRapidaMs: 1_000,
    latenciaLentaMs: 3_000,
    sucessosParaAcelerar: 3,
  },
  contratacoes: {
    concorrenciaInicial: 2,
    concorrenciaMaxima: 5,
    pausaInicialMs: 200,
    pausaMinimaMs: 50,
    pausaMaximaMs: 5_000,
    latenciaRapidaMs: 500,
    latenciaLentaMs: 1_500,
    sucessosParaAcelerar: 3,
  },
};

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function lerRelogioMs(agora) {
  const valor = agora();

  return valor instanceof Date ? valor.getTime() : Number(valor);
}

function pausaDaVariavelDeAmbiente() {
  if (process.env.COLETA_PAUSA_MS === undefined) return undefined;

  const valor = Number(process.env.COLETA_PAUSA_MS);

  return Number.isFinite(valor) && valor >= 0 ? valor : undefined;
}

function resolverConfiguracaoDaBase(nome, { pausaMs, ajustes = {} }) {
  const padrao = CONFIGURACAO_DAS_BASES[nome];
  const pausaBase =
    pausaMs !== undefined
      ? pausaMs
      : (pausaDaVariavelDeAmbiente() ?? padrao.pausaInicialMs);
  const pausaInicialMs = ajustes.pausaInicialMs ?? pausaBase;
  const pausaMinimaMs =
    ajustes.pausaMinimaMs ?? Math.min(pausaInicialMs, padrao.pausaMinimaMs);
  const pausaMaximaMs =
    ajustes.pausaMaximaMs ?? Math.max(pausaInicialMs, padrao.pausaMaximaMs);
  const concorrenciaMaxima = Math.max(
    1,
    ajustes.concorrenciaMaxima ?? padrao.concorrenciaMaxima,
  );
  const concorrenciaInicial = Math.min(
    concorrenciaMaxima,
    Math.max(1, ajustes.concorrenciaInicial ?? padrao.concorrenciaInicial),
  );

  return {
    concorrenciaMinima: 1,
    concorrenciaInicial,
    concorrenciaMaxima,
    pausaInicialMs,
    pausaMinimaMs,
    pausaMaximaMs,
    latenciaRapidaMs: ajustes.latenciaRapidaMs ?? padrao.latenciaRapidaMs,
    latenciaLentaMs: ajustes.latenciaLentaMs ?? padrao.latenciaLentaMs,
    sucessosParaAcelerar:
      ajustes.sucessosParaAcelerar ?? padrao.sucessosParaAcelerar,
  };
}

function criarControladorDeBase(config) {
  return {
    ...config,
    concorrencia: config.concorrenciaInicial,
    pausaMs: config.pausaInicialMs,
    resfriamentoAte: 0,
    proximoEnvioEm: null,
    sucessosSeguidos: 0,
    emAndamento: 0,
    fila: [],
  };
}

function ehTempoEsgotado(erro) {
  return erro?.name === "TimeoutError" || erro?.status === 408;
}

function ehErroRepetivel(erro) {
  if (erro?.status === undefined) return true;

  return erro.status === 408 || erro.status === 429 || erro.status >= 500;
}

function retryAfterEmMs(resposta, agoraMs) {
  const valor = resposta?.headers?.get?.("retry-after");

  if (!valor) return null;

  const segundos = Number(valor);

  if (Number.isFinite(segundos) && segundos > 0) {
    return Math.ceil(segundos * 1000);
  }

  const instante = Date.parse(valor);

  if (!Number.isNaN(instante)) {
    return Math.max(0, instante - agoraMs);
  }

  return null;
}

function erroDoPncp(resposta, url, agoraMs) {
  const erro = new Error(
    `PNCP respondeu com status ${resposta.status}: ${url}`,
  );

  erro.status = resposta.status;

  if (resposta.status === 429) {
    const retryAfter = retryAfterEmMs(resposta, agoraMs);

    if (retryAfter !== null) erro.retryAfterMs = retryAfter;
  }

  return erro;
}

function montarUrlConsulta(caminho, parametros) {
  const url = new URL(`${URL_BASE}/${caminho}`);

  for (const [nome, valor] of Object.entries(parametros)) {
    url.searchParams.set(nome, valor);
  }

  return url.toString();
}

// Cria um cliente do PNCP com repetição exponencial, resfriamento dedicado
// para 429, métricas (chamadas, recusas_429, tempos_esgotados) e controle
// adaptativo de concorrência e pausa por base (consulta x contratações).
// Aceita `agora`, `esperar` e `fetch` injetáveis para testes determinísticos.
function criarCliente({
  fetch: fetchCustomizado,
  agora = Date.now,
  esperar = esperarDeVerdade,
  repeticoes = REPETICOES_PADRAO,
  esperaInicialMs = ESPERA_INICIAL_PADRAO_MS,
  esperaInicial429Ms = ESPERA_INICIAL_DE_429_MS,
  pausaMs,
  bases: ajustesDeBases = {},
} = {}) {
  const fetchImpl = (...args) =>
    (fetchCustomizado ?? globalThis.fetch)(...args);
  const contadores = {
    chamadas: 0,
    recusas_429: 0,
    tempos_esgotados: 0,
  };
  const controladores = {
    consulta: criarControladorDeBase(
      resolverConfiguracaoDaBase("consulta", {
        pausaMs,
        ajustes: ajustesDeBases.consulta,
      }),
    ),
    contratacoes: criarControladorDeBase(
      resolverConfiguracaoDaBase("contratacoes", {
        pausaMs,
        ajustes: ajustesDeBases.contratacoes,
      }),
    ),
  };

  // Mantém a noção de tempo coerente tanto com relógio simulado que avança
  // dentro de `esperar` quanto com testes que apenas registram as esperas.
  let deslocamentoLogicoMs = 0;

  function instanteAtual() {
    return lerRelogioMs(agora) + deslocamentoLogicoMs;
  }

  async function aguardar(ms) {
    if (ms <= 0) return;

    const antes = lerRelogioMs(agora);

    await esperar(ms);

    const avancoReal = Math.max(0, lerRelogioMs(agora) - antes);

    if (avancoReal < ms) {
      deslocamentoLogicoMs += ms - avancoReal;
    }
  }

  function acordarFila(controlador) {
    while (
      controlador.emAndamento < controlador.concorrencia &&
      controlador.fila.length > 0
    ) {
      controlador.emAndamento++;
      controlador.fila.shift()();
    }
  }

  function adquirirVaga(controlador) {
    if (controlador.emAndamento < controlador.concorrencia) {
      controlador.emAndamento++;
      return Promise.resolve();
    }

    return new Promise((resolver) => {
      controlador.fila.push(resolver);
    });
  }

  function liberarVaga(controlador) {
    controlador.emAndamento--;

    const proximo = instanteAtual() + controlador.pausaMs;

    controlador.proximoEnvioEm =
      controlador.emAndamento === 0
        ? proximo
        : Math.max(controlador.proximoEnvioEm ?? 0, proximo);

    acordarFila(controlador);
  }

  function registrarSucesso(controlador, latenciaMs) {
    if (latenciaMs >= controlador.latenciaLentaMs) {
      controlador.sucessosSeguidos = 0;
      controlador.concorrencia = Math.max(
        controlador.concorrenciaMinima,
        controlador.concorrencia - 1,
      );
      controlador.pausaMs = Math.min(
        controlador.pausaMaximaMs,
        Math.max(
          Math.round(controlador.pausaMs * 1.5),
          controlador.pausaMs + 100,
        ),
      );
      return;
    }

    if (latenciaMs <= controlador.latenciaRapidaMs) {
      controlador.sucessosSeguidos++;

      if (controlador.sucessosSeguidos >= controlador.sucessosParaAcelerar) {
        controlador.sucessosSeguidos = 0;
        controlador.concorrencia = Math.min(
          controlador.concorrenciaMaxima,
          controlador.concorrencia + 1,
        );
        controlador.pausaMs = Math.max(
          controlador.pausaMinimaMs,
          Math.floor(controlador.pausaMs * 0.75),
        );
      }
      return;
    }

    controlador.sucessosSeguidos = 0;
  }

  function registrarFalhaTransitoria(controlador) {
    controlador.sucessosSeguidos = 0;
    controlador.concorrencia = Math.max(
      controlador.concorrenciaMinima,
      Math.floor(controlador.concorrencia / 2),
    );
    controlador.pausaMs = Math.min(
      controlador.pausaMaximaMs,
      Math.max(
        Math.round(controlador.pausaMs * 1.5),
        controlador.pausaMs + 250,
      ),
    );
  }

  function registrarRecusa429(controlador, agoraMs, espera429) {
    controlador.sucessosSeguidos = 0;
    controlador.concorrencia = controlador.concorrenciaMinima;
    controlador.pausaMs = Math.min(
      controlador.pausaMaximaMs,
      Math.max(controlador.pausaMs * 2, controlador.pausaInicialMs * 2, 1_000),
    );
    controlador.resfriamentoAte = Math.max(
      controlador.resfriamentoAte,
      agoraMs + espera429,
    );
  }

  async function aguardarJanelaDeEnvio(
    controlador,
    { pularPausa = false } = {},
  ) {
    for (;;) {
      const agoraMs = instanteAtual();
      const alvoResfriamento = controlador.resfriamentoAte;
      const alvoPausa =
        !pularPausa && controlador.proximoEnvioEm !== null
          ? controlador.proximoEnvioEm
          : agoraMs;
      const alvo = Math.max(agoraMs, alvoResfriamento, alvoPausa);

      if (alvo <= agoraMs) {
        if (!pularPausa) {
          controlador.proximoEnvioEm = agoraMs + controlador.pausaMs;
        }
        return;
      }

      if (!pularPausa) {
        controlador.proximoEnvioEm = alvo + controlador.pausaMs;
      }

      await aguardar(alvo - agoraMs);

      if (instanteAtual() >= controlador.resfriamentoAte) {
        return;
      }
    }
  }

  async function requisitar(
    nomeDaBase,
    url,
    {
      tempoMaximoMs = TEMPO_MAXIMO_DA_CHAMADA_MS,
      em204,
      aceitar404 = false,
    } = {},
  ) {
    const controlador = controladores[nomeDaBase];

    for (let repeticao = 0; ; repeticao++) {
      let esperaAntesDeRepetir = null;

      await adquirirVaga(controlador);

      try {
        await aguardarJanelaDeEnvio(controlador, {
          pularPausa: repeticao > 0,
        });

        contadores.chamadas++;
        const inicioChamada = lerRelogioMs(agora);

        const resposta = await fetchImpl(url, {
          signal: AbortSignal.timeout(tempoMaximoMs),
        });

        let resultado;

        if (resposta.status === 204 && em204 !== undefined) {
          resultado = typeof em204 === "function" ? em204() : em204;
        } else if (aceitar404 && resposta.status === 404) {
          resultado = null;
        } else if (!resposta.ok) {
          throw erroDoPncp(resposta, url, instanteAtual());
        } else {
          resultado = await resposta.json();
        }

        const latenciaMs = Math.max(0, lerRelogioMs(agora) - inicioChamada);

        registrarSucesso(controlador, latenciaMs);

        return resultado;
      } catch (erro) {
        const agoraMs = instanteAtual();

        if (erro?.status === 429) {
          contadores.recusas_429++;
          const esperaPadrao = esperaInicial429Ms * 2 ** repeticao;
          const espera429 =
            erro.retryAfterMs !== undefined
              ? Math.max(esperaPadrao, erro.retryAfterMs)
              : esperaPadrao;

          registrarRecusa429(controlador, agoraMs, espera429);

          if (repeticao >= repeticoes) throw erro;

          esperaAntesDeRepetir = espera429;
        } else {
          if (ehTempoEsgotado(erro)) contadores.tempos_esgotados++;

          if (!ehErroRepetivel(erro)) throw erro;

          registrarFalhaTransitoria(controlador);

          if (repeticao >= repeticoes) throw erro;

          esperaAntesDeRepetir = esperaInicialMs * 2 ** repeticao;
        }
      } finally {
        liberarVaga(controlador);
      }

      if (esperaAntesDeRepetir !== null) {
        await aguardar(esperaAntesDeRepetir);
      }
    }
  }

  async function buscarDetalhes(detalhe, { cnpj, ano, sequencial }) {
    const registros = [];

    for (let pagina = 1; ; pagina++) {
      const url = new URL(
        `${URL_BASE_DAS_CONTRATACOES}/orgaos/${cnpj}/compras/${ano}/${sequencial}/${detalhe}`,
      );

      url.searchParams.set("pagina", pagina);
      url.searchParams.set("tamanhoPagina", TAMANHO_DA_PAGINA_DE_DETALHES);

      const daPagina = await requisitar("contratacoes", url.toString(), {
        em204: null,
      });

      if (daPagina === null) return registros;

      registros.push(...daPagina);

      // A resposta não traz o total de páginas: só a página cheia indica que
      // pode haver mais.
      if (daPagina.length < TAMANHO_DA_PAGINA_DE_DETALHES) return registros;
    }
  }

  function buscarPagina(caminho, parametros, tempoMaximoMs) {
    const url = montarUrlConsulta(caminho, parametros);

    return requisitar("consulta", url, {
      tempoMaximoMs,
      em204: () => ({ data: [], totalPaginas: 0 }),
    });
  }

  function buscarPropostasAbertas({ dataFinal, pagina, tamanhoPagina }) {
    const url = montarUrlConsulta("contratacoes/proposta", {
      dataFinal,
      pagina,
      tamanhoPagina,
    });

    return requisitar("consulta", url, { em204: () => ({ data: [] }) });
  }

  function buscarAtualizadas({
    dataInicial,
    dataFinal,
    modalidade,
    pagina,
    tamanhoPagina,
  }) {
    const url = montarUrlConsulta("contratacoes/atualizacao", {
      dataInicial,
      dataFinal,
      codigoModalidadeContratacao: modalidade,
      pagina,
      tamanhoPagina,
    });

    return requisitar("consulta", url, {
      em204: () => ({ data: [], totalRegistros: 0, totalPaginas: 0 }),
    });
  }

  function buscarCompra({ cnpj, ano, sequencial }) {
    const url = `${URL_BASE}/orgaos/${cnpj}/compras/${ano}/${sequencial}`;

    return requisitar("consulta", url, { aceitar404: true });
  }

  function buscarItens(contratacao) {
    return buscarDetalhes("itens", contratacao);
  }

  function buscarArquivos(contratacao) {
    return buscarDetalhes("arquivos", contratacao);
  }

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

  async function buscarAtasDaCompra({ cnpj, ano, sequencial }) {
    const url = `${URL_BASE_DAS_CONTRATACOES}/orgaos/${cnpj}/compras/${ano}/${sequencial}/atas`;
    const corpo = await requisitar("contratacoes", url, { em204: () => [] });

    return Array.isArray(corpo) ? corpo : (corpo.data ?? []);
  }

  // Quem ganhou o item: um registro por fornecedor (o registro de preços
  // pode ter mais de um), cancelados inclusive. Sem resultado, o PNCP
  // responde 204: lista vazia.
  async function buscarResultadosDoItem({ cnpj, ano, sequencial, numeroItem }) {
    const url = `${URL_BASE_DAS_CONTRATACOES}/orgaos/${cnpj}/compras/${ano}/${sequencial}/itens/${numeroItem}/resultados`;
    const corpo = await requisitar("contratacoes", url, { em204: () => [] });

    return Array.isArray(corpo) ? corpo : [];
  }

  function medidas() {
    return { ...contadores };
  }

  function ritmo() {
    return {
      consulta: {
        concorrencia: controladores.consulta.concorrencia,
        pausaMs: controladores.consulta.pausaMs,
        resfriamentoAte: controladores.consulta.resfriamentoAte,
      },
      contratacoes: {
        concorrencia: controladores.contratacoes.concorrencia,
        pausaMs: controladores.contratacoes.pausaMs,
        resfriamentoAte: controladores.contratacoes.resfriamentoAte,
      },
    };
  }

  return {
    buscarPropostasAbertas,
    buscarAtualizadas,
    buscarCompra,
    buscarItens,
    buscarArquivos,
    buscarContratosAtualizados,
    buscarAtasAtualizadas,
    buscarContratosDoOrgao,
    buscarAtasDaCompra,
    buscarResultadosDoItem,
    medidas,
    ritmo,
  };
}

const METODOS_DIRETOS = [
  "buscarContratosAtualizados",
  "buscarAtasAtualizadas",
  "buscarContratosDoOrgao",
  "buscarAtasDaCompra",
  "buscarResultadosDoItem",
  "buscarCompra",
  "buscarPropostasAbertas",
  "buscarAtualizadas",
  "buscarItens",
  "buscarArquivos",
];

exports.criarCliente = criarCliente;

for (const metodo of METODOS_DIRETOS) {
  exports[metodo] = (parametros, opcoes) =>
    criarCliente(opcoes)[metodo](parametros);
}
