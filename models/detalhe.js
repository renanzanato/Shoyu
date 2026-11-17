const database = require("../infra/database.js");

// numeroControlePNCP -> numero_controle_pncp
function nomeDaColuna(campo) {
  return campo.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

// Deixa uma tabela de detalhes do edital ("itens" ou "arquivos") igual à
// lista que o PNCP mandou: cria os registros novos, atualiza os que já
// existiam e apaga os que não vieram mais.
//
// - tabela: "itens" ou "arquivos".
// - chave: coluna que identifica o registro dentro do edital.
// - tipos: { coluna: tipo no Postgres } das colunas que vêm do converter.
// - registros: [{ convertido, bruto }], o registro convertido e como o PNCP
//   mandou.
//
// Devolve quantos registros ficaram salvos.
async function substituirDoEdital({
  tabela,
  chave,
  tipos,
  numeroControlePncp,
  registros,
}) {
  // Se o PNCP repetir um registro, vale o último: o Postgres não aceita
  // gravar a mesma linha duas vezes no mesmo comando.
  const porChave = new Map();

  for (const { convertido, bruto } of registros) {
    const linha = { dados_pncp: bruto };

    for (const [campo, valor] of Object.entries(convertido)) {
      linha[nomeDaColuna(campo)] = valor;
    }

    porChave.set(linha[chave], linha);
  }

  const colunas = [...Object.keys(tipos), "dados_pncp"];
  const definicoes = [
    ...Object.entries(tipos).map(([coluna, tipo]) => `${coluna} ${tipo}`),
    "dados_pncp jsonb",
  ];
  const atualizacoes = colunas
    .filter((coluna) => coluna !== chave)
    .map((coluna) => `${coluna} = EXCLUDED.${coluna}`);

  // Tudo em um comando só: ou o edital fica com a lista nova inteira, ou
  // continua como estava. A lista vai como JSON e o Postgres a abre em linhas.
  const resultado = await database.query({
    text: `
      WITH edital AS (
        SELECT id FROM editais WHERE numero_controle_pncp = $1
      ),
      recebidos AS (
        SELECT *
        FROM jsonb_to_recordset($2::jsonb) AS recebido(${definicoes.join(", ")})
      ),
      gravados AS (
        INSERT INTO ${tabela} (edital_id, ${colunas.join(", ")})
        SELECT edital.id, ${colunas.map((coluna) => `recebidos.${coluna}`).join(", ")}
        FROM edital
        CROSS JOIN recebidos
        ON CONFLICT (edital_id, ${chave}) DO UPDATE
        SET ${atualizacoes.join(", ")}, atualizado_em = now()
        RETURNING 1
      ),
      apagados AS (
        DELETE FROM ${tabela}
        USING edital
        WHERE ${tabela}.edital_id = edital.id
          AND ${tabela}.${chave} NOT IN (SELECT ${chave} FROM recebidos)
        RETURNING 1
      )
      SELECT
        (SELECT count(*)::int FROM gravados) AS gravados,
        (SELECT count(*)::int FROM apagados) AS apagados;
    `,
    values: [numeroControlePncp, JSON.stringify([...porChave.values()])],
  });

  return resultado.rows[0].gravados;
}

exports.nomeDaColuna = nomeDaColuna;
exports.substituirDoEdital = substituirDoEdital;
