// Dispara qualquer modo da coleta horária chamando /api/v1/cron em lotes pelo
// contrato uniforme (`proximo` + `restantes`), até `proximo` ser null ou
// `restantes` zerar. O workflow de coleta o usa no disparo à mão
// (.github/workflows/coleta.yaml).
//
// Zero dependências de pacotes externos: roda direto com Node no runner.
//
// Uso: CRON_URL=https://.../api/v1/cron CRON_SECRET=... node infra/scripts/disparar-coleta.js
//
// Variáveis opcionais:
// - MODO_DA_COLETA: "completa" (padrão do servidor), "incremental", "detalhes",
//   "atos", "atos-antigos", "revalidacao", "origem", "qualidade",
//   "sessao-publica" (.github/workflows/sessao-publica.yaml) (ou outro
//   modo futuro suportado pelo endpoint no mesmo contrato).
// - COLETA_ID: UUID da coleta alvo no modo "qualidade" (opcional; sem ele,
//   registra na última coleta concluída).
// - PAGINAS_POR_CHAMADA: páginas do PNCP por chamada na coleta completa e na
//   incremental (padrão 5).
// - LIMITE_DE_CHAMADAS: para depois deste tanto de chamadas (padrão 1000).
// - INTERCALAR_A_CADA_MINUTOS: em rodadas longas fora da incremental, intercala
//   uma incremental a cada N minutos (padrão 60; 0 desativa) para manter a
//   Garantia de 3 horas, e em seguida a conferência na origem, para a fase
//   confirmada (que vale 3 horas) não esperar o fim da rodada.

// Quantas vezes a mesma chamada é tentada antes de desistir.
const TENTATIVAS = 3;

// Em rodadas longas (ex.: Onda 2 de detalhes ou completa), intercala uma
// coleta incremental a cada 1 hora — bem abaixo da janela de Garantia de 3h.
const INTERVALO_DE_INTERCALACAO_MS = 60 * 60 * 1000;

// Tamanho padrão do lote por modo quando `limite` não é informado.
const LIMITE_PADRAO_POR_MODO = {
  completa: 5,
  incremental: 5,
  detalhes: 25,
  atos: 10,
  "atos-antigos": 20,
  origem: 100,
  revalidacao: 50,
  resultados: 20,
  avisos: 50,
  "sessao-publica": 10,
};

// Campos de controle/metadados ou métricas do PNCP tratados à parte na soma.
const CAMPOS_NAO_SOMADOS = new Set([
  "modo",
  "proximo",
  "restantes",
  "coleta_id",
  "revalidacao_id",
  "interrompida",
  "total_registros",
  "duracao_ms",
  "atraso_total_s",
  "atraso_maximo_s",
  "sumidos",
  "chamadas",
  "recusas_429",
  "tempos_esgotados",
  "indicadores",
]);

const MEDIDAS_DO_PNCP = [
  ["chamadas", "chamadasAoPncp"],
  ["recusas_429", "recusas429"],
  ["tempos_esgotados", "temposEsgotados"],
];

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function lerRelogioMs(agora) {
  const valor = agora();

  return valor instanceof Date ? valor.getTime() : Number(valor);
}

function limiteDoModo(modo, { limite, paginasPorChamada }) {
  if (limite !== undefined) return limite;
  if (!modo || modo === "completa" || modo === "incremental") {
    return paginasPorChamada;
  }

  return LIMITE_PADRAO_POR_MODO[modo];
}

function urlDoLote(url, { modo, limite, coletaId, proximo }) {
  const destino = new URL(url);

  if (modo) destino.searchParams.set("modo", modo);
  if (limite !== undefined && limite !== null) {
    destino.searchParams.set("limite", limite);
  }
  if (coletaId !== undefined && coletaId !== null) {
    destino.searchParams.set("coletaId", coletaId);
  }
  if (proximo !== null && proximo !== undefined) {
    destino.searchParams.set("proximo", proximo);
  }

  return destino.toString();
}

function somarMapa(destino, origem) {
  for (const [chave, valor] of Object.entries(origem)) {
    if (typeof valor === "number") {
      destino[chave] = (destino[chave] ?? 0) + valor;
    }
  }
}

function contagensDoLote(lote) {
  const contagens = {};

  for (const [chave, valor] of Object.entries(lote)) {
    if (CAMPOS_NAO_SOMADOS.has(chave)) continue;

    if (
      typeof valor === "number" ||
      (valor && typeof valor === "object" && !Array.isArray(valor))
    ) {
      contagens[chave] = valor;
    }
  }

  return contagens;
}

function acumularLote(total, lote) {
  total.chamadas++;
  total.restantes = lote.restantes ?? null;

  if (lote.coleta_id) total.coleta_id = lote.coleta_id;

  for (const [origem, destino] of MEDIDAS_DO_PNCP) {
    if (typeof lote[origem] === "number") {
      total[destino] = (total[destino] ?? 0) + lote[origem];
    }
  }

  for (const [chave, valor] of Object.entries(lote)) {
    if (CAMPOS_NAO_SOMADOS.has(chave)) continue;

    if (typeof valor === "number") {
      total[chave] = (total[chave] ?? 0) + valor;
    } else if (valor && typeof valor === "object" && !Array.isArray(valor)) {
      total[chave] ??= {};
      somarMapa(total[chave], valor);
    }
  }
}

function resumoDoLote(modo, chamada, lote) {
  const restantes =
    lote.restantes === null || lote.restantes === undefined
      ? "restantes desconhecidos"
      : `${lote.restantes} restantes`;

  return `[${modo}] lote ${chamada}: ${JSON.stringify(contagensDoLote(lote))}, ${restantes}.`;
}

async function chamarCron(url, segredo, fetchImpl) {
  const resposta = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${segredo}` },
  });

  if (!resposta.ok) {
    const erro = new Error(`O cron respondeu com status ${resposta.status}.`);

    // 409: a incremental não tem coleta anterior de onde partir.
    erro.status = resposta.status;

    // Erro de quem chama (segredo errado, parâmetro inválido): repetir não
    // adianta.
    erro.semRepeticao = resposta.status >= 400 && resposta.status < 500;

    throw erro;
  }

  return resposta.json();
}

async function chamarCronComRepeticao(
  url,
  segredo,
  { fetchImpl, esperar, avisar },
) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await chamarCron(url, segredo, fetchImpl);
    } catch (erro) {
      if (erro.semRepeticao || tentativa === TENTATIVAS) throw erro;

      avisar(`Tentativa ${tentativa} falhou (${erro.message}). Repetindo...`);
      await esperar(5000 * tentativa);
    }
  }
}

async function dispararColeta({
  url,
  segredo,
  modo,
  limite,
  coletaId,
  paginasPorChamada = 5,
  limiteDeChamadas = 1000,
  encerrarNoLimite = false,
  agora = Date.now,
  intercalarCadaMs = INTERVALO_DE_INTERCALACAO_MS,
  fetch: fetchCustomizado,
  esperar = esperarDeVerdade,
  avisar = console.log,
}) {
  if (!url) throw new Error("Falta a URL do cron (CRON_URL).");
  if (!segredo) throw new Error("Falta o segredo do cron (CRON_SECRET).");

  const fetchImpl = (...args) =>
    (fetchCustomizado ?? globalThis.fetch)(...args);
  const modoEfetivo = modo ?? "completa";
  const limiteEfetivo = limiteDoModo(modo, { limite, paginasPorChamada });
  const podeIntercalar =
    modoEfetivo !== "incremental" &&
    modoEfetivo !== "qualidade" &&
    typeof intercalarCadaMs === "number" &&
    intercalarCadaMs > 0;
  const total = { chamadas: 0, restantes: null };
  let ultimaPresencaEm = lerRelogioMs(agora);
  let proximo = null;

  for (;;) {
    if (total.chamadas === (encerrarNoLimite ? 1 : limiteDeChamadas)) {
      if (encerrarNoLimite) return total;
      throw new Error(
        `O modo ${modoEfetivo} não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
      );
    }

    let lote;

    try {
      lote = await chamarCronComRepeticao(
        urlDoLote(url, { modo, limite: limiteEfetivo, coletaId, proximo }),
        segredo,
        { fetchImpl, esperar, avisar },
      );
    } catch (erro) {
      if (total.coleta_id && !erro.coletaId) erro.coletaId = total.coleta_id;
      throw erro;
    }

    acumularLote(total, lote);
    avisar(resumoDoLote(modoEfetivo, total.chamadas, lote));

    if (lote.interrompida) {
      const erro = new Error(
        "A coleta foi interrompida: muitas páginas seguidas com erro.",
      );

      if (total.coleta_id) erro.coletaId = total.coleta_id;
      throw erro;
    }

    proximo = lote.proximo || null;

    if (proximo === null || lote.restantes === 0) return total;

    if (
      podeIntercalar &&
      lerRelogioMs(agora) - ultimaPresencaEm >= intercalarCadaMs
    ) {
      avisar(
        `[${modoEfetivo}] intercalando coleta incremental para manter a Garantia de 3 horas.`,
      );

      try {
        await dispararColeta({
          url,
          segredo,
          modo: "incremental",
          paginasPorChamada,
          limiteDeChamadas,
          agora,
          intercalarCadaMs: 0,
          fetch: fetchCustomizado,
          esperar,
          avisar,
        });
        total.intercalacoes = (total.intercalacoes ?? 0) + 1;
      } catch (erro) {
        if (erro.status === 409) {
          avisar(
            `[${modoEfetivo}] sem coleta anterior para intercalar incremental; seguindo.`,
          );
        } else {
          avisar(
            `[${modoEfetivo}] intercalação incremental falhou (${erro.message}); seguindo.`,
          );
          total.intercalacoesComErro = (total.intercalacoesComErro ?? 0) + 1;
        }
      }

      // A fase confirmada na origem vale 3 horas. A rodada longa (completa
      // ou detalhes) estoura o tempo do workflow antes de chegar no modo
      // origem do fim, e a cobertura cai a zero. Confere no mesmo ritmo da
      // incremental, um lote por vez: sem limite, a origem segurava a rodada por horas.
      if (modoEfetivo !== "origem") {
        avisar(
          `[${modoEfetivo}] intercalando conferência na origem para a fase não vencer.`,
        );

        try {
          await dispararColeta({
            url,
            segredo,
            modo: "origem",
            encerrarNoLimite: true,
            paginasPorChamada,
            limiteDeChamadas,
            agora,
            intercalarCadaMs: 0,
            fetch: fetchCustomizado,
            esperar,
            avisar,
          });
          total.intercalacoesDeOrigem = (total.intercalacoesDeOrigem ?? 0) + 1;
        } catch (erro) {
          avisar(
            `[${modoEfetivo}] intercalação da conferência na origem falhou (${erro.message}); seguindo.`,
          );
          total.intercalacoesDeOrigemComErro =
            (total.intercalacoesDeOrigemComErro ?? 0) + 1;
        }
      }

      ultimaPresencaEm = lerRelogioMs(agora);
    }
  }
}

exports.dispararColeta = dispararColeta;

// Só roda quando o arquivo é chamado direto pelo node, não quando é importado
// pelos testes.
if (require.main === module) {
  const minutosDeIntercalacao =
    process.env.INTERCALAR_A_CADA_MINUTOS !== undefined
      ? Number(process.env.INTERCALAR_A_CADA_MINUTOS)
      : 60;

  dispararColeta({
    url: process.env.CRON_URL,
    segredo: process.env.CRON_SECRET,
    modo: process.env.MODO_DA_COLETA || undefined,
    coletaId: process.env.COLETA_ID || undefined,
    paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
    limiteDeChamadas: Number(process.env.LIMITE_DE_CHAMADAS || 1000),
    intercalarCadaMs:
      Number.isFinite(minutosDeIntercalacao) && minutosDeIntercalacao >= 0
        ? minutosDeIntercalacao * 60 * 1000
        : INTERVALO_DE_INTERCALACAO_MS,
  })
    .then((total) => {
      console.log("Coleta finalizada:", total);
    })
    .catch((erro) => {
      console.error(erro.message);
      process.exit(1);
    });
}
