const database = require("../infra/database.js");

// Retenção do banco quente (issue #164). O Neon gratuito tem 1 GB e o
// histórico inteiro não cabe nele para sempre. A regra: edital encerrado
// há mais de DIAS_NO_QUENTE e sem vínculo com usuário (funil, rascunho,
// lance, envio, sessão pública) vira agregado em historico_agregado e
// índice mínimo em editais_arquivados, e sai do quente com itens,
// arquivos, conferências e resultados. O detalhe volta sob demanda do
// PNCP pelo numero_controle_pncp, que é a fonte viva. Roda em lote na
// qualidade da coleta, de hora em hora, para nunca mais bater 100%.
const DIAS_NO_QUENTE = 30;
const LIMITE_PADRAO = 500;

async function aplicar({ limite = LIMITE_PADRAO, dias = DIAS_NO_QUENTE } = {}) {
  return database.transacao(async (client) => {
    await client.query({
      text: `
      CREATE TEMP TABLE candidatos_retencao ON COMMIT DROP AS
      SELECT e.id, e.numero_controle_pncp, e.orgao_cnpj, e.ano_compra,
             e.sequencial_compra, e.data_encerramento_proposta,
             coalesce(e.unidade_uf_sigla, '') AS uf,
             coalesce(e.modalidade_id, -1) AS modalidade_id,
             coalesce(e.valor_total_estimado, 0) AS valor_estimado,
             coalesce(e.valor_total_homologado, 0) AS valor_homologado
      FROM editais e
      WHERE e.data_encerramento_proposta IS NOT NULL
        AND e.data_encerramento_proposta < now() - ($1 || ' days')::interval
        AND NOT EXISTS (SELECT 1 FROM funil f WHERE f.edital_id = e.id)
        AND NOT EXISTS (
          SELECT 1 FROM rascunhos_da_proposta r WHERE r.edital_id = e.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM lances_na_disputa l WHERE l.edital_id = e.id
        )
        AND NOT EXISTS (SELECT 1 FROM envios v WHERE v.edital_id = e.id)
        AND NOT EXISTS (
          SELECT 1 FROM mensagens_na_sessao m WHERE m.edital_id = e.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM pendencias_na_sessao p WHERE p.edital_id = e.id
        )
      ORDER BY e.data_encerramento_proposta
      LIMIT $2;
      `,
      values: [String(dias), limite],
    });

    const candidatos = await client.query(
      "SELECT count(*)::int AS total FROM candidatos_retencao;",
    );
    const total = candidatos.rows[0].total;
    if (total === 0) {
      return { arquivados: 0, itens: 0, arquivos: 0 };
    }

    await client.query(`
      INSERT INTO editais_arquivados (
        numero_controle_pncp, orgao_cnpj, ano_compra, sequencial_compra,
        data_encerramento_proposta
      )
      SELECT numero_controle_pncp, orgao_cnpj, ano_compra,
             sequencial_compra, data_encerramento_proposta
      FROM candidatos_retencao
      ON CONFLICT (numero_controle_pncp) DO NOTHING;
    `);

    await client.query(`
      INSERT INTO historico_agregado (
        mes, uf, modalidade_id, editais, itens, itens_com_resultado,
        valor_estimado, valor_homologado
      )
      SELECT
        date_trunc('month', por_edital.data_encerramento_proposta)::date,
        por_edital.uf,
        por_edital.modalidade_id,
        count(*),
        sum(por_edital.itens),
        sum(por_edital.itens_com_resultado),
        sum(por_edital.valor_estimado),
        sum(por_edital.valor_homologado)
      FROM (
        SELECT c.data_encerramento_proposta, c.uf, c.modalidade_id,
               c.valor_estimado, c.valor_homologado,
               count(i.id) AS itens,
               count(i.id) FILTER (
                 WHERE i.dados_pncp ->> 'temResultado' = 'true'
               ) AS itens_com_resultado
        FROM candidatos_retencao c
        LEFT JOIN itens i ON i.edital_id = c.id
        GROUP BY c.id, c.data_encerramento_proposta, c.uf,
                 c.modalidade_id, c.valor_estimado, c.valor_homologado
      ) por_edital
      GROUP BY 1, 2, 3
      ON CONFLICT (mes, uf, modalidade_id) DO UPDATE SET
        editais = historico_agregado.editais + EXCLUDED.editais,
        itens = historico_agregado.itens + EXCLUDED.itens,
        itens_com_resultado =
          historico_agregado.itens_com_resultado +
          EXCLUDED.itens_com_resultado,
        valor_estimado =
          historico_agregado.valor_estimado + EXCLUDED.valor_estimado,
        valor_homologado =
          historico_agregado.valor_homologado + EXCLUDED.valor_homologado,
        atualizado_em = now();
    `);

    const itens = await client.query(`
      DELETE FROM itens
      WHERE edital_id IN (SELECT id FROM candidatos_retencao);
    `);
    const arquivos = await client.query(`
      DELETE FROM arquivos
      WHERE edital_id IN (SELECT id FROM candidatos_retencao);
    `);
    await client.query(`
      DELETE FROM resultados_dos_itens
      WHERE edital_id IN (SELECT id FROM candidatos_retencao);
    `);
    await client.query(`
      DELETE FROM conferencias_na_origem
      WHERE edital_id IN (SELECT id FROM candidatos_retencao);
    `);
    await client.query(`
      DELETE FROM conferencias
      WHERE edital_id IN (SELECT id FROM candidatos_retencao);
    `);
    const editais = await client.query(`
      DELETE FROM editais
      WHERE id IN (SELECT id FROM candidatos_retencao);
    `);

    return {
      arquivados: editais.rowCount,
      itens: itens.rowCount,
      arquivos: arquivos.rowCount,
    };
  });
}

module.exports = { aplicar, DIAS_NO_QUENTE, LIMITE_PADRAO };
