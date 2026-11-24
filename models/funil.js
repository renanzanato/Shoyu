const database = require("../infra/database.js");

// O funil de quem entrou, na empresa que ele acompanha (tabela funil):
// "Quero participar" põe o edital em Analisando, e a pessoa avança etapa por
// etapa até o Resultado. "Não me interessa" marca o edital como descartado,
// para a lista de editais não mostrar de novo.

const ETAPAS = [
  { id: "analisando", nome: "Analisando" },
  { id: "documentos", nome: "Documentos" },
  { id: "proposta_enviada", nome: "Proposta enviada" },
  { id: "resultado", nome: "Resultado" },
];

const DESCARTADO = "descartado";

const ACEITAS = new Set([DESCARTADO, ...ETAPAS.map(({ id }) => id)]);

class ErroEtapaInvalida extends Error {
  constructor(etapa) {
    super(
      `Etapa inválida: ${JSON.stringify(etapa)}. Use ${[...ACEITAS].join(", ")}.`,
    );
    this.name = "ErroEtapaInvalida";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idValido(id) {
  return typeof id === "string" && UUID.test(id);
}

// Os dados do edital que o cartão do funil mostra.
const COLUNAS = `
  funil.edital_id,
  funil.etapa,
  funil.atualizado_em,
  editais.objeto_compra,
  editais.resumo,
  editais.orgao_razao_social,
  editais.unidade_municipio_nome,
  editais.unidade_uf_sigla,
  editais.valor_total_estimado,
  editais.data_encerramento_proposta
`;

// { empresaId, itens, descartados } da empresa que o usuário acompanha: os
// descartados ficam de fora dos itens, com os mesmos dados do edital, para a
// pessoa poder restaurar. empresaId null: ele ainda não escolheu empresa.
async function listar(usuarioId) {
  const resultado = await database.query({
    text: `
      SELECT usuarios.empresa_id, ${COLUNAS}
      FROM usuarios
      LEFT JOIN funil
        ON funil.usuario_id = usuarios.id
        AND funil.empresa_id = usuarios.empresa_id
      LEFT JOIN editais ON editais.id = funil.edital_id
      WHERE usuarios.id = $1
      ORDER BY funil.atualizado_em;
    `,
    values: [usuarioId],
  });

  const empresaId = resultado.rows[0]?.empresa_id ?? null;
  const linhas = resultado.rows.filter((linha) => linha.edital_id);

  const itens = linhas.map(({ empresa_id: _, ...item }) => item);

  return {
    empresaId,
    itens: itens.filter((item) => item.etapa !== DESCARTADO),
    descartados: itens.filter((item) => item.etapa === DESCARTADO),
  };
}

// Põe o edital na etapa (ou descarta). Devolve o item do funil, ou null se
// o usuário não escolheu empresa ou o edital não existe.
async function mover(usuarioId, editalId, etapa) {
  if (!ACEITAS.has(etapa)) throw new ErroEtapaInvalida(etapa);
  if (!idValido(editalId)) return null;

  const resultado = await database.query({
    text: `
      WITH gravado AS (
        INSERT INTO funil (usuario_id, empresa_id, edital_id, etapa)
        SELECT usuarios.id, usuarios.empresa_id, editais.id, $3
        FROM usuarios, editais
        WHERE usuarios.id = $1
          AND usuarios.empresa_id IS NOT NULL
          AND editais.id = $2
        ON CONFLICT (usuario_id, empresa_id, edital_id) DO UPDATE
          SET etapa = EXCLUDED.etapa, atualizado_em = now()
        RETURNING *
      )
      SELECT ${COLUNAS}
      FROM gravado AS funil JOIN editais ON editais.id = funil.edital_id;
    `,
    values: [usuarioId, editalId, etapa],
  });

  return resultado.rows[0] ?? null;
}

// Tira o edital do funil (e dos descartados): ele volta para a lista.
async function remover(usuarioId, editalId) {
  if (!idValido(editalId)) return;

  await database.query({
    text: `
      DELETE FROM funil
      USING usuarios
      WHERE funil.usuario_id = usuarios.id
        AND funil.empresa_id = usuarios.empresa_id
        AND usuarios.id = $1
        AND funil.edital_id = $2;
    `,
    values: [usuarioId, editalId],
  });
}

exports.ETAPAS = ETAPAS;
exports.DESCARTADO = DESCARTADO;
exports.ErroEtapaInvalida = ErroEtapaInvalida;
exports.listar = listar;
exports.mover = mover;
exports.remover = remover;
