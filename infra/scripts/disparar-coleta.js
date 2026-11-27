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
// - MODO_DA_COLETA: "completa" (padrão do servidor), "incremental", "atos",
//   "atos-antigos", "revalidacao", "origem" (ou outro modo futuro suportado
//   pelo endpoint no mesmo contrato).
// - PAGINAS_POR_CHAMADA: páginas do PNCP por chamada na coleta completa e na
//   incremental (padrão 5).
// - LIMITE_DE_CHAMADAS: para depois deste tanto de chamadas (padrão 1000).

// Quantas vezes a mesma chamada é tentada antes de desistir.
const TENTATIVAS = 3;

// Tamanho padrão do lote por modo quando `limite` não é informado.
const LIMITE_PADRAO_POR_MODO = {
  completa: 5,
  incremental: 5,
  atos: 10,
  "atos-antigos": 20,
  origem: 100,
  revalidacao: 50,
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
]);

const MEDIDAS_DO_PNCP = [
  ["chamadas", "chamadasAoPncp"],
  ["recusas_429", "recusas429"],
  ["tempos_esgotados", "temposEsgotados"],
];

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function limiteDoModo(modo, { limite, paginasPorChamada }) {
  if (limite !== undefined) return limite;
  if (!modo || modo === "completa" || modo === "incremental") {
    return paginasPorChamada;
  }

  return LIMITE_PADRAO_POR_MODO[modo];
}

function urlDoLote(url, { modo, limite, proximo }) {
  const destino = new URL(url);

  if (modo) destino.searchParams.set("modo", modo);
  if (limite !== undefined && limite !== null) {
    destino.searchParams.set("limite", limite);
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
  paginasPorChamada = 5,
  limiteDeChamadas = 1000,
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
  const total = { chamadas: 0, restantes: null };
  let proximo = null;

  for (;;) {
    if (total.chamadas === limiteDeChamadas) {
      throw new Error(
        `O modo ${modoEfetivo} não terminou dentro do limite de ${limiteDeChamadas} chamadas.`,
      );
    }

    const lote = await chamarCronComRepeticao(
      urlDoLote(url, { modo, limite: limiteEfetivo, proximo }),
      segredo,
      { fetchImpl, esperar, avisar },
    );

    acumularLote(total, lote);
    avisar(resumoDoLote(modoEfetivo, total.chamadas, lote));

    if (lote.interrompida) {
      throw new Error(
        "A coleta foi interrompida: muitas páginas seguidas com erro.",
      );
    }

    proximo = lote.proximo || null;

    if (proximo === null || lote.restantes === 0) return total;
  }
}

exports.dispararColeta = dispararColeta;

// Só roda quando o arquivo é chamado direto pelo node, não quando é importado
// pelos testes.
if (require.main === module) {
  dispararColeta({
    url: process.env.CRON_URL,
    segredo: process.env.CRON_SECRET,
    modo: process.env.MODO_DA_COLETA || undefined,
    paginasPorChamada: Number(process.env.PAGINAS_POR_CHAMADA || 5),
    limiteDeChamadas: Number(process.env.LIMITE_DE_CHAMADAS || 1000),
  })
    .then((total) => {
      console.log("Coleta finalizada:", total);
    })
    .catch((erro) => {
      console.error(erro.message);
      process.exit(1);
    });
}
