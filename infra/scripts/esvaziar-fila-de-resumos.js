// Gera os resumos com IA de todos os editais que estão na fila, em lotes,
// sem passar pelo cron. Serve para pôr em dia um atraso grande; no dia a
// dia, a coleta já gera os resumos dos editais novos.
//
// Precisa de IA_PROVEDOR, IA_MODELO e da chave no .env.development:
//   npm run resumos:fila
//
// Variáveis opcionais: RESUMOS_SIMULTANEOS e RESUMO_PAUSA_MS (ver
// models/resumo.js) e RESUMOS_POR_LOTE (padrão 200).
const ia = require("../ia.js");
const resumo = require("../../models/resumo.js");

const POR_LOTE = Number(process.env.RESUMOS_POR_LOTE ?? 200);

async function esvaziar() {
  if (!ia.configurada()) {
    console.error(
      "Defina IA_PROVEDOR, IA_MODELO e a chave do provedor (ANTHROPIC_API_KEY ou GEMINI_API_KEY) no .env.development.",
    );
    process.exitCode = 1;
    return;
  }

  const inicio = Date.now();
  const total = { gerados: 0, comErro: 0 };

  for (let lote = 1; ; lote++) {
    const contagem = await resumo.gerarPendentes({ limite: POR_LOTE });

    total.gerados += contagem.gerados;
    total.comErro += contagem.comErro;

    const minutos = ((Date.now() - inicio) / 60_000).toFixed(1);

    console.log(
      `Lote ${lote}: ${contagem.gerados} gerados, ${contagem.comErro} com erro, ${contagem.pulados} na fila (${minutos} min).`,
    );

    if (contagem.pulados === 0) break;

    // Nenhum avanço: a IA parou de atender (fora do ar ou limite de uso).
    if (contagem.gerados === 0) {
      console.error(
        "A IA parou de atender. Rode de novo daqui a pouco para continuar.",
      );
      process.exitCode = 1;
      break;
    }
  }

  console.log(`\nTotal: ${total.gerados} gerados, ${total.comErro} com erro.`);
}

esvaziar().then(() => process.exit());
