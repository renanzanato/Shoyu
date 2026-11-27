// Prepara um edital completo para os testes, pela interface pública do
// agregado (salvar + hidratarDetalhes). Ramos explícitos e carimbos que o
// cabeçalho sozinho não grava são ajustados em seguida.
const database = require("../infra/database.js");
const edital = require("../models/edital.js");

async function ler(numero) {
  const resultado = await database.query({
    text: `
      SELECT id, ramos, detalhes_coletados_em, arquivos_coletados_em
      FROM editais
      WHERE numero_controle_pncp = $1;
    `,
    values: [numero],
  });

  return resultado.rows[0];
}

async function semear(
  itemPncp,
  { itens, arquivos, ramos, detalhesColetados, arquivosColetados } = {},
) {
  const resultado = await edital.salvar(itemPncp);
  const numero = itemPncp.numeroControlePNCP ?? null;
  let itensSalvos = 0;
  let arquivosSalvos = 0;

  if (itens !== undefined || arquivos !== undefined) {
    const hidratado = await edital.hidratarDetalhes(numero, {
      ...(itens !== undefined ? { itens } : {}),
      ...(arquivos !== undefined ? { arquivos } : {}),
    });

    itensSalvos = hidratado.itens;
    arquivosSalvos = hidratado.arquivos;
  }

  const linha = await ler(numero);
  const ajustes = [];
  const valores = [linha.id];
  const temDetalhes = itens !== undefined || arquivos !== undefined;
  const carimbarDetalhes =
    detalhesColetados ?? (temDetalhes ? true : undefined);
  const carimbarArquivos =
    arquivosColetados ??
    (arquivos !== undefined || detalhesColetados === true ? true : undefined);

  if (ramos !== undefined) {
    valores.push(ramos);
    ajustes.push(`ramos = $${valores.length}`);
  }

  if (carimbarDetalhes === true) {
    ajustes.push("detalhes_coletados_em = now()");
  } else if (carimbarDetalhes === false) {
    ajustes.push("detalhes_coletados_em = NULL");
  }

  if (carimbarArquivos === true) {
    ajustes.push("arquivos_coletados_em = now()");
  } else if (carimbarArquivos === false) {
    ajustes.push("arquivos_coletados_em = NULL");
  }

  if (ajustes.length > 0) {
    await database.query({
      text: `UPDATE editais SET ${ajustes.join(", ")} WHERE id = $1;`,
      values: valores,
    });
  }

  const final = ajustes.length > 0 ? await ler(numero) : linha;

  return {
    id: final.id,
    numeroControlePNCP: numero,
    resultado,
    itens: itensSalvos,
    arquivos: arquivosSalvos,
    ramos: final.ramos,
  };
}

module.exports = { semear };
