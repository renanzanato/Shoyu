const database = require("../infra/database.js");
const pncp = require("../infra/pncp.js");
const avisos = require("./avisos.js");
const catalogo = require("./catalogo.js");
const funil = require("./funil.js");

// O resultado pelo PNCP (issue #68, ADR 0003): grátis e sem credencial.
//
// Só para os editais que estão no Funil de alguma empresa, fora de
// Analisando e Descartados (funil.ETAPAS_ACOMPANHADAS), o Shoyu pede ao PNCP
// os itens da compra e, dos que têm resultado, quem ganhou
// (/itens/{n}/resultados). Guarda tudo em resultados_dos_itens; a página do
// edital mostra. Edital fora do Funil não gera chamada nenhuma.
//
// O resultado está completo quando todo item foi resolvido (tem um
// resultado informado, ou foi cancelado, deserto ou fracassado) e algum item
// tem vencedor. Aí, para cada empresa que acompanha o edital: "ganhou" se o
// fornecedor de algum item é o CNPJ dela, senão "perdeu". Um contrato
// publicado no PNCP com o CNPJ da empresa (atos_da_compra, coletados de hora
// em hora em models/atos-da-compra.js) também é "ganhou", mesmo com itens
// ainda sem resultado. Resultado só parcial não move nada.
//
// Um resultado guardado move o edital para Resultado no Funil
// (funil.registrarResultado) e gera um aviso (models/avisos.js).

// Item que acabou sem vencedor: 3 = anulado/revogado/cancelado, 4 = deserto,
// 5 = fracassado (situacaoCompraItem do PNCP).
const SITUACOES_SEM_VENCEDOR = new Set([3, 4, 5]);
// situacaoCompraItemResultadoId: 1 = informado, 2 = cancelado.
const RESULTADO_CANCELADO = 2;
// O mesmo edital é consultado de novo só depois disto: uma vez por rodada
// da coleta horária.
const INTERVALO_DE_RECONSULTA = "50 minutes";

function cancelado(registro) {
  return (
    registro.situacaoCompraItemResultadoId === RESULTADO_CANCELADO ||
    Boolean(registro.dataCancelamento)
  );
}

function converter(registro) {
  return {
    numero_item: registro.numeroItem,
    sequencial_resultado: registro.sequencialResultado ?? 1,
    ni_fornecedor: registro.niFornecedor ?? null,
    nome_fornecedor: registro.nomeRazaoSocialFornecedor ?? null,
    quantidade_homologada: registro.quantidadeHomologada ?? null,
    valor_unitario_homologado: registro.valorUnitarioHomologado ?? null,
    valor_total_homologado: registro.valorTotalHomologado ?? null,
    situacao: cancelado(registro) ? "cancelado" : "informado",
    data_resultado: registro.dataResultado?.slice(0, 10) ?? null,
    dados: registro,
  };
}

// Completo: todo item resolvido e ao menos um com vencedor.
function completo(itens, registros) {
  const comVencedor = new Set(
    registros
      .filter((registro) => !cancelado(registro))
      .map((registro) => registro.numeroItem),
  );

  return (
    itens.length > 0 &&
    comVencedor.size > 0 &&
    itens.every(
      (item) =>
        comVencedor.has(item.numeroItem) ||
        SITUACOES_SEM_VENCEDOR.has(item.situacaoCompraItem),
    )
  );
}

const CONDICAO_DA_FILA = `
  editais.resultados_completos_em IS NULL
  AND editais.orgao_cnpj IS NOT NULL
  AND editais.ano_compra IS NOT NULL
  AND editais.sequencial_compra IS NOT NULL
  AND (
    editais.resultados_conferidos_em IS NULL
    OR editais.resultados_conferidos_em < now() - interval '${INTERVALO_DE_RECONSULTA}'
  )
  AND EXISTS (
    SELECT 1 FROM funil
    WHERE funil.edital_id = editais.id AND funil.etapa = ANY($1)
  )
`;

async function fila(limite) {
  const resultado = await database.query({
    text: `
      SELECT id, orgao_cnpj, ano_compra, sequencial_compra
      FROM editais
      WHERE ${CONDICAO_DA_FILA}
      ORDER BY resultados_conferidos_em ASC NULLS FIRST, id
      LIMIT $2;
    `,
    values: [funil.ETAPAS_ACOMPANHADAS, limite],
  });

  return resultado.rows;
}

async function contarFila() {
  const resultado = await database.query({
    text: `SELECT count(*)::int AS total FROM editais WHERE ${CONDICAO_DA_FILA};`,
    values: [funil.ETAPAS_ACOMPANHADAS],
  });

  return resultado.rows[0].total;
}

// Os resultados de um edital, como o PNCP manda agora. Devolve se ficou
// completo.
async function conferirEdital(cliente, edital) {
  const compra = {
    cnpj: edital.orgao_cnpj,
    ano: edital.ano_compra,
    sequencial: edital.sequencial_compra,
  };
  const itens = await cliente.buscarItens(compra);
  const registros = [];

  for (const item of itens) {
    if (!item.temResultado) continue;

    registros.push(
      ...(await cliente.buscarResultadosDoItem({
        ...compra,
        numeroItem: item.numeroItem,
      })),
    );
  }

  const ficouCompleto = completo(itens, registros);

  await database.transacao(async (tx) => {
    await tx.query({
      text: "DELETE FROM resultados_dos_itens WHERE edital_id = $1;",
      values: [edital.id],
    });
    await tx.query({
      text: `
        INSERT INTO resultados_dos_itens (
          edital_id, numero_item, sequencial_resultado, ni_fornecedor,
          nome_fornecedor, quantidade_homologada, valor_unitario_homologado,
          valor_total_homologado, situacao, data_resultado, dados_pncp
        )
        SELECT $1, r.numero_item, r.sequencial_resultado, r.ni_fornecedor,
          r.nome_fornecedor, r.quantidade_homologada,
          r.valor_unitario_homologado, r.valor_total_homologado, r.situacao,
          r.data_resultado::date, r.dados
        FROM jsonb_to_recordset($2::jsonb) AS r(
          numero_item integer, sequencial_resultado integer,
          ni_fornecedor text, nome_fornecedor text,
          quantidade_homologada numeric, valor_unitario_homologado numeric,
          valor_total_homologado numeric, situacao text,
          data_resultado text, dados jsonb
        )
        ON CONFLICT DO NOTHING;
      `,
      values: [edital.id, JSON.stringify(registros.map(converter))],
    });
    await tx.query({
      text: `
        UPDATE editais SET
          resultados_conferidos_em = now(),
          resultados_completos_em = CASE WHEN $2 THEN now() END
        WHERE id = $1;
      `,
      values: [edital.id, ficouCompleto],
    });
  });

  return ficouCompleto;
}

async function marcarConferido(editalId) {
  await database.query({
    text: "UPDATE editais SET resultados_conferidos_em = now() WHERE id = $1;",
    values: [editalId],
  });
}

// O que o PNCP diz sobre o edital para a empresa: { resultado, fonte }, ou
// null enquanto não há resultado que decida.
async function resultadoParaEmpresa(editalId, cnpjDaEmpresa) {
  const consulta = await database.query({
    text: `
      SELECT editais.orgao_cnpj, editais.ano_compra, editais.sequencial_compra,
        editais.resultados_completos_em IS NOT NULL AS completo,
        EXISTS (
          SELECT 1 FROM resultados_dos_itens
          WHERE resultados_dos_itens.edital_id = editais.id
            AND resultados_dos_itens.situacao = 'informado'
            AND resultados_dos_itens.ni_fornecedor = $2
        ) AS ganhou_item,
        (
          SELECT jsonb_build_object(
            'tipo', atos.tipo,
            'numero_controle_pncp', atos.numero_controle_pncp
          )
          FROM atos_da_compra AS atos
          WHERE atos.numero_controle_pncp_compra = editais.numero_controle_pncp
            AND atos.tipo = 'contrato'
            AND NOT atos.cancelado
            AND atos.dados_pncp->>'niFornecedor' = $2
          ORDER BY atos.data_assinatura
          LIMIT 1
        ) AS contrato
      FROM editais
      WHERE editais.id = $1;
    `,
    values: [editalId, cnpjDaEmpresa],
  });
  const linha = consulta.rows[0];

  if (!linha) return null;
  if (linha.contrato) {
    return { resultado: "ganhou", fonte: catalogo.linkDoAto(linha.contrato) };
  }
  if (!linha.completo) return null;

  return {
    resultado: linha.ganhou_item ? "ganhou" : "perdeu",
    fonte: catalogo.linkNoPncp(linha),
  };
}

// Leva o resultado aos itens do Funil que ainda não têm, e avisa cada
// Usuário uma vez. Devolve quantos o Shoyu moveu para Resultado.
async function aplicarNoFunil() {
  let movidos = 0;

  for (const item of await funil.semResultado()) {
    const achado = await resultadoParaEmpresa(
      item.edital_id,
      item.empresa_cnpj,
    );

    if (!achado) continue;

    const gravado = await funil.registrarResultado(
      {
        usuarioId: item.usuario_id,
        empresaId: item.empresa_id,
        editalId: item.edital_id,
      },
      achado,
    );

    if (!gravado) continue;

    if (gravado.movido) movidos++;

    await avisos.registrarResultado({
      usuarioId: item.usuario_id,
      empresaId: item.empresa_id,
      editalId: item.edital_id,
      ...achado,
      movido: gravado.movido,
    });
  }

  return movidos;
}

// Um lote do modo "resultados" do cron: até `limite` editais do Funil sem
// resultado completo e não conferidos nesta rodada. Devolve { conferidos,
// completos, movidos, erros, falhas, proximo, restantes, chamadas,
// recusas_429, tempos_esgotados }.
async function conferir({ limite = 20, ...opcoes } = {}) {
  const cliente = opcoes.cliente ?? pncp.criarCliente(opcoes);
  let conferidos = 0;
  let completos = 0;
  const falhas = [];

  for (const edital of await fila(limite)) {
    try {
      if (await conferirEdital(cliente, edital)) completos++;
      conferidos++;
    } catch (erro) {
      // Fica para a próxima rodada.
      await marcarConferido(edital.id);
      falhas.push({ edital_id: edital.id, erro: erro.message });
    }
  }

  const movidos = await aplicarNoFunil();
  const restantes = await contarFila();

  return {
    conferidos,
    completos,
    movidos,
    erros: falhas.length,
    falhas,
    proximo: restantes > 0 && conferidos > 0 ? { continuar: true } : null,
    restantes,
    ...cliente.medidas(),
  };
}

exports.conferir = conferir;
