const database = require("../infra/database.js");
const pncp = require("../infra/pncp.js");
const elegibilidade = require("./elegibilidade.js");

// Contratos e atas de registro de preço que o PNCP liga a uma compra
// (numeroControlePncpCompra). Com um deles, a disputa já aconteceu
// (models/elegibilidade.js), mesmo que a compra siga "divulgada" e os itens
// sem resultado. Guarda só os das compras que o Shoyu tem (tabela
// atos_da_compra).
//
// - coletarAtualizados: toda hora, o que o PNCP incluiu ou atualizou desde
//   a última coleta terminada (o país todo, em páginas de 500).
// - carregarOrgaos: uma vez por órgão com edital aberto no feed, os
//   contratos antigos e as atas de cada compra: os atualizados só trazem o
//   que mudou daqui para a frente.

const TAMANHO_DA_PAGINA = 500;
const TIPOS = ["contratos", "atas"];
// O PNCP recusa janelas de mais de 365 dias na consulta por órgão.
const DIAS_POR_JANELA = 365;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

const DIA_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// "2026-11-20" do dia em Brasília.
function diaEmBrasilia(momento) {
  return DIA_EM_BRASILIA.format(momento);
}

// "2026-11-20" -> "20261120", como o PNCP pede.
function noFormatoDoPncp(dia) {
  return dia.replaceAll("-", "");
}

function converterContrato(contrato) {
  return {
    numero: contrato.numeroControlePNCP,
    compra: contrato.numeroControlePncpCompra,
    tipo: "contrato",
    data_assinatura: contrato.dataAssinatura?.slice(0, 10) ?? null,
    fornecedor: contrato.nomeRazaoSocialFornecedor ?? null,
    cancelado: false,
    dados: { niFornecedor: contrato.niFornecedor ?? null },
  };
}

// A ata dos atualizados traz o número da compra; a da consulta por compra,
// não: `compra` completa.
function converterAta(ata, compra) {
  return {
    numero: ata.numeroControlePNCPAta ?? ata.numeroControlePNCP,
    compra: ata.numeroControlePNCPCompra ?? compra,
    tipo: "ata",
    data_assinatura: ata.dataAssinatura?.slice(0, 10) ?? null,
    fornecedor: null,
    cancelado: Boolean(ata.cancelado),
    dados: { niFornecedor: ata.niFornecedor ?? null },
  };
}

// Guarda os atos das compras que o Shoyu tem; o mesmo ato de novo
// atualiza. Devolve quantos guardou.
async function salvar(atos) {
  const porNumero = new Map();

  for (const ato of atos) {
    if (ato.numero && ato.compra) porNumero.set(ato.numero, ato);
  }

  if (porNumero.size === 0) return 0;

  const resultado = await database.query({
    text: `
      INSERT INTO atos_da_compra (
        numero_controle_pncp, numero_controle_pncp_compra, tipo,
        data_assinatura, fornecedor, cancelado, dados_pncp, coletado_em
      )
      SELECT ato.numero, ato.compra, ato.tipo, ato.data_assinatura::date,
        ato.fornecedor, ato.cancelado, ato.dados, now()
      FROM jsonb_to_recordset($1::jsonb) AS ato(
        numero text, compra text, tipo text, data_assinatura text,
        fornecedor text, cancelado boolean, dados jsonb
      )
      WHERE EXISTS (
        SELECT 1 FROM editais WHERE editais.numero_controle_pncp = ato.compra
      )
      ON CONFLICT (numero_controle_pncp) DO UPDATE SET
        numero_controle_pncp_compra = EXCLUDED.numero_controle_pncp_compra,
        data_assinatura = EXCLUDED.data_assinatura,
        fornecedor = EXCLUDED.fornecedor,
        cancelado = EXCLUDED.cancelado,
        dados_pncp = EXCLUDED.dados_pncp,
        coletado_em = EXCLUDED.coletado_em
      RETURNING 1;
    `,
    values: [JSON.stringify([...porNumero.values()])],
  });

  return resultado.rowCount;
}

async function novaColeta(agora) {
  // A janela começa no dia (de Brasília) em que começou a última coleta
  // terminada; sem nenhuma, hoje.
  const anterior = await database.query(`
    SELECT iniciada_em FROM coletas_de_atos
    WHERE finalizada_em IS NOT NULL
    ORDER BY iniciada_em DESC
    LIMIT 1;
  `);
  const hoje = diaEmBrasilia(agora);
  const inicio = anterior.rows[0]
    ? diaEmBrasilia(anterior.rows[0].iniciada_em)
    : hoje;

  const criada = await database.query({
    text: `
      INSERT INTO coletas_de_atos (iniciada_em, data_inicial, data_final)
      VALUES ($1, $2, $3)
      RETURNING *;
    `,
    values: [agora, inicio, hoje],
  });

  return criada.rows[0];
}

async function coletaEmAndamento(id) {
  const resultado = await database.query({
    text: "SELECT * FROM coletas_de_atos WHERE id = $1 AND finalizada_em IS NULL;",
    values: [id],
  });

  return resultado.rows[0] ?? null;
}

function diaDoBanco(data) {
  // O pg devolve date como Date à meia-noite local; o dia é o do banco.
  return data instanceof Date
    ? `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`
    : String(data).slice(0, 10);
}

// Uma rodada dos atualizados, em lotes de até `limite` páginas.
// Devolve { coleta_id, salvos, proximo, restantes, chamadas, recusas_429,
// tempos_esgotados }: proximo traz { coletaId, tipo, pagina } para continuar
// a mesma coleta no lote seguinte, ou null se terminou.
async function coletarAtualizados({
  limite = 10,
  proximo,
  agora = () => new Date(),
  ...opcoes
} = {}) {
  const coleta = proximo?.coletaId
    ? await coletaEmAndamento(proximo.coletaId)
    : await novaColeta(agora());

  if (!coleta) return null;

  const clientePncp = opcoes.cliente ?? pncp.criarCliente({ ...opcoes, agora });
  const janela = {
    dataInicial: noFormatoDoPncp(diaDoBanco(coleta.data_inicial)),
    dataFinal: noFormatoDoPncp(diaDoBanco(coleta.data_final)),
  };
  let tipo = coleta.tipo_atual;
  let pagina = coleta.pagina_atual;
  let salvos = 0;
  let totalPaginasDoTipo = null;

  for (let lidas = 0; lidas < limite && tipo !== null; lidas++) {
    let resposta;

    try {
      const buscar =
        tipo === "contratos"
          ? clientePncp.buscarContratosAtualizados
          : clientePncp.buscarAtasAtualizadas;

      resposta = await buscar({
        ...janela,
        pagina,
        tamanhoPagina: TAMANHO_DA_PAGINA,
      });
    } catch (erro) {
      await database.query({
        text: "UPDATE coletas_de_atos SET erro = $2, salvos = salvos + $3 WHERE id = $1;",
        values: [coleta.id, erro.message, salvos],
      });

      throw erro;
    }

    const converter = tipo === "contratos" ? converterContrato : converterAta;

    salvos += await salvar((resposta.data ?? []).map((ato) => converter(ato)));

    const totalPaginas = resposta.totalPaginas ?? 0;

    if (pagina < totalPaginas) {
      pagina++;
      totalPaginasDoTipo = totalPaginas;
    } else {
      tipo = TIPOS[TIPOS.indexOf(tipo) + 1] ?? null;
      pagina = 1;
      totalPaginasDoTipo = null;
    }
  }

  await database.query({
    text: `
      UPDATE coletas_de_atos SET
        tipo_atual = coalesce($2, tipo_atual),
        pagina_atual = $3,
        salvos = salvos + $4,
        erro = NULL,
        finalizada_em = CASE WHEN $2::text IS NULL THEN now() END
      WHERE id = $1;
    `,
    values: [coleta.id, tipo, pagina, salvos],
  });

  const restantes =
    tipo === null
      ? 0
      : tipo === TIPOS.at(-1) && totalPaginasDoTipo !== null
        ? Math.max(totalPaginasDoTipo - pagina + 1, 0)
        : null;

  return {
    coleta_id: coleta.id,
    salvos,
    proximo: tipo === null ? null : { coletaId: coleta.id, tipo, pagina },
    restantes,
    ...clientePncp.medidas(),
  };
}

// As janelas de até 365 dias, de `inicio` a `fim` ("AAAA-MM-DD").
function janelas(inicio, fim) {
  const lista = [];
  let de = new Date(`${inicio}T12:00:00Z`);
  const ate = new Date(`${fim}T12:00:00Z`);

  while (de <= ate) {
    const limite = new Date(de.getTime() + (DIAS_POR_JANELA - 1) * UM_DIA_MS);
    const final = limite < ate ? limite : ate;

    lista.push({
      dataInicial: noFormatoDoPncp(de.toISOString().slice(0, 10)),
      dataFinal: noFormatoDoPncp(final.toISOString().slice(0, 10)),
    });
    de = new Date(final.getTime() + UM_DIA_MS);
  }

  return lista;
}

// Os editais abertos com disputa dos órgãos ainda não carregados.
async function orgaosPendentes({ cnpjs, limite }) {
  const valores = [elegibilidade.MODALIDADES_COM_DISPUTA, limite];
  const filtroDeCnpj = cnpjs
    ? `AND editais.orgao_cnpj = ANY($${valores.push(cnpjs)})`
    : "";
  const condicao = `
    editais.modalidade_id = ANY($1)
    AND editais.orgao_cnpj IS NOT NULL
    AND (
      editais.data_encerramento_proposta IS NULL
      OR editais.data_encerramento_proposta >= now()
    )
    AND NOT EXISTS (
      SELECT 1 FROM cargas_de_atos
      WHERE cargas_de_atos.orgao_cnpj = editais.orgao_cnpj
    )
    ${filtroDeCnpj}
  `;

  const resultado = await database.query({
    text: `
      WITH orgaos AS (
        SELECT DISTINCT orgao_cnpj FROM editais
        WHERE ${condicao}
        ORDER BY orgao_cnpj
        LIMIT $2
      )
      SELECT editais.orgao_cnpj, editais.numero_controle_pncp,
        editais.ano_compra, editais.sequencial_compra,
        editais.data_publicacao_pncp
      FROM editais JOIN orgaos USING (orgao_cnpj)
      WHERE ${condicao};
    `,
    values: valores,
  });
  // Os mesmos parâmetros; o $2 (limite) só para o tipo ficar definido.
  const total = await database.query({
    text: `
      SELECT count(DISTINCT orgao_cnpj)::int AS total FROM editais
      WHERE ${condicao} AND $2::int IS NOT NULL;
    `,
    values: valores,
  });

  const porOrgao = new Map();

  for (const linha of resultado.rows) {
    if (!porOrgao.has(linha.orgao_cnpj)) porOrgao.set(linha.orgao_cnpj, []);
    porOrgao.get(linha.orgao_cnpj).push(linha);
  }

  return { porOrgao, total: total.rows[0].total };
}

// Carrega os contratos e atas antigos de até `limite` órgãos com edital
// aberto no feed: os contratos do órgão desde a compra aberta mais antiga e
// as atas de cada compra aberta. `cnpjs` (opcional) restringe a esses
// órgãos. Devolve { orgaos, salvos, erros, falhas: [{ cnpj, erro }],
// proximo, restantes, chamadas, recusas_429, tempos_esgotados }.
async function carregarOrgaos({
  limite = 20,
  agora = () => new Date(),
  cnpjs,
  ...opcoes
} = {}) {
  const { porOrgao, total } = await orgaosPendentes({ cnpjs, limite });
  const clientePncp = opcoes.cliente ?? pncp.criarCliente({ ...opcoes, agora });
  const hoje = diaEmBrasilia(agora());
  let salvos = 0;
  const falhas = [];
  let carregados = 0;

  for (const [cnpj, editais] of porOrgao) {
    try {
      let doOrgao = 0;
      const maisAntiga = editais
        .map((linha) => linha.data_publicacao_pncp)
        .filter(Boolean)
        .sort((a, b) => a - b)[0];
      const inicio = maisAntiga
        ? diaEmBrasilia(maisAntiga)
        : diaEmBrasilia(new Date(agora().getTime() - 365 * UM_DIA_MS));

      for (const janela of janelas(inicio, hoje)) {
        for (let pagina = 1; ; pagina++) {
          const resposta = await clientePncp.buscarContratosDoOrgao({
            cnpj,
            ...janela,
            pagina,
            tamanhoPagina: TAMANHO_DA_PAGINA,
          });

          doOrgao += await salvar(
            (resposta.data ?? []).map((contrato) =>
              converterContrato(contrato),
            ),
          );

          if (pagina >= (resposta.totalPaginas ?? 0)) break;
        }
      }

      for (const linha of editais) {
        if (!linha.ano_compra || !linha.sequencial_compra) continue;

        const atas = await clientePncp.buscarAtasDaCompra({
          cnpj,
          ano: linha.ano_compra,
          sequencial: linha.sequencial_compra,
        });

        doOrgao += await salvar(
          atas.map((ata) => converterAta(ata, linha.numero_controle_pncp)),
        );
      }

      await database.query({
        text: `
          INSERT INTO cargas_de_atos (orgao_cnpj, carregado_em, salvos)
          VALUES ($1, now(), $2)
          ON CONFLICT (orgao_cnpj) DO UPDATE SET
            carregado_em = EXCLUDED.carregado_em, salvos = EXCLUDED.salvos;
        `,
        values: [cnpj, doOrgao],
      });

      salvos += doOrgao;
      carregados++;
    } catch (erro) {
      // O órgão fica para a próxima rodada.
      falhas.push({ cnpj, erro: erro.message });
    }
  }

  const restantes = Math.max(total - carregados, 0);

  return {
    orgaos: carregados,
    salvos,
    erros: falhas.length,
    falhas,
    proximo: restantes > 0 && carregados > 0 ? { continuar: true } : null,
    restantes,
    ...clientePncp.medidas(),
  };
}

exports.coletarAtualizados = coletarAtualizados;
exports.carregarOrgaos = carregarOrgaos;
