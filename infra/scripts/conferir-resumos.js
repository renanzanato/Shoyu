// Conferência manual dos resumos com IA: gera até 10 resumos pendentes e
// mostra, para cada um dos 10 mais recentes, o objeto e os itens originais
// ao lado do resumo, com o link do edital. Confira se nada foi inventado.
//
// Precisa de IA_PROVEDOR, IA_MODELO e da chave no .env.development:
//   npm run resumos:conferir
const database = require("../database.js");
const ia = require("../ia.js");
const edital = require("../../models/edital.js");
const resumo = require("../../models/resumo.js");

const QUANTOS = 10;
const ITENS_MOSTRADOS = 5;

async function conferir() {
  if (!ia.configurada()) {
    console.error(
      "Defina IA_PROVEDOR, IA_MODELO e a chave do provedor (ANTHROPIC_API_KEY ou GEMINI_API_KEY) no .env.development.",
    );
    process.exitCode = 1;
    return;
  }

  const contagem = await resumo.gerarPendentes({ limite: QUANTOS });

  console.log(
    `Gerados agora: ${contagem.gerados}, com erro: ${contagem.comErro}, ainda na fila: ${contagem.pulados}.\n`,
  );

  const recentes = await database.query({
    text: `
      SELECT id, objeto_compra, resumo, resumo_modelo, link_sistema_origem,
             orgao_cnpj, ano_compra, sequencial_compra
      FROM editais
      WHERE resumo IS NOT NULL
      ORDER BY resumo_gerado_em DESC
      LIMIT $1;
    `,
    values: [QUANTOS],
  });

  for (const [indice, linha] of recentes.rows.entries()) {
    const itens = await database.query({
      text: `
        SELECT numero_item, descricao, quantidade, unidade_medida
        FROM itens WHERE edital_id = $1 ORDER BY numero_item LIMIT $2;
      `,
      values: [linha.id, ITENS_MOSTRADOS],
    });

    console.log(
      `=== ${indice + 1}. ${edital.links(linha).link_pncp ?? linha.id}`,
    );
    console.log(`Objeto original: ${linha.objeto_compra}`);

    for (const item of itens.rows) {
      console.log(
        `  item ${item.numero_item}: ${item.descricao} (${item.quantidade ?? "?"} ${item.unidade_medida ?? ""})`,
      );
    }

    console.log(`Resumo (${linha.resumo_modelo}):`);
    console.log(`  o que compra: ${linha.resumo.o_que_compra}`);
    console.log(
      `  quantidade principal: ${linha.resumo.quantidade_principal ?? "-"}`,
    );
    console.log(
      `  valor: ${linha.resumo.valor ?? "não informado"} | prazo: ${linha.resumo.prazo ?? "-"} | onde: ${linha.resumo.onde ?? "-"}`,
    );
    console.log("");
  }
}

conferir().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});
