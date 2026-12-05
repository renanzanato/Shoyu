const database = require("../infra/database.js");

// O funil de quem entrou, na empresa que ele acompanha (tabela funil):
// "Quero participar" põe o edital em Analisando, e a pessoa avança etapa por
// etapa até o Resultado. "Não me interessa" marca o edital como descartado,
// para a lista de editais não mostrar de novo.
//
// Cada item guarda quem o moveu por último (a pessoa ou o Shoyu, com a
// fonte). O Shoyu move sozinho para Resultado quando o PNCP publica o
// resultado (models/resultado-no-pncp.js). O resultado que ele achou fica no
// item mesmo quando a pessoa escolhe outra etapa: é a divergência, que o
// cartão mostra com a fonte para a pessoa decidir.

const ETAPAS = [
  { id: "analisando", nome: "Analisando" },
  { id: "documentos", nome: "Documentos" },
  { id: "proposta_enviada", nome: "Proposta enviada" },
  { id: "disputa", nome: "Disputa" },
  { id: "habilitacao", nome: "Habilitação" },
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
  funil.movido_por,
  funil.fonte,
  funil.resultado,
  funil.resultado_fonte,
  (funil.resultado IS NOT NULL AND funil.etapa <> 'resultado') AS divergente,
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

// Põe o edital na etapa (ou descarta), como escolha da pessoa. Devolve o item do funil, ou null se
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
          SET etapa = EXCLUDED.etapa,
            movido_por = 'pessoa',
            fonte = NULL,
            atualizado_em = now()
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

// As etapas em que o Shoyu procura o resultado no PNCP: a empresa já está
// perseguindo o edital (não está só Analisando, nem Descartado).
const ETAPAS_ACOMPANHADAS = ETAPAS.map(({ id }) => id).filter(
  (id) => id !== "analisando",
);

// Os itens do Funil em etapa acompanhada que ainda não têm o resultado do
// Shoyu, com o CNPJ da empresa: [{ usuario_id, empresa_id, edital_id,
// empresa_cnpj }].
async function semResultado() {
  const resultado = await database.query({
    text: `
      SELECT funil.usuario_id, funil.empresa_id, funil.edital_id,
        empresas.cnpj AS empresa_cnpj
      FROM funil JOIN empresas ON empresas.id = funil.empresa_id
      WHERE funil.etapa = ANY($1) AND funil.resultado IS NULL;
    `,
    values: [ETAPAS_ACOMPANHADAS],
  });

  return resultado.rows;
}

// Guarda o resultado que o Shoyu achou no PNCP. Se a pessoa já escolheu
// Resultado, ele só ganha a marcação e a fonte. Senão, o Shoyu move para
// Resultado, como quem moveu. Uma vez guardado, o resultado não move mais o
// item: se a pessoa tirar o edital de Resultado, ele fica onde ela pôs, e o
// cartão mostra a divergência. Devolve { movido } ou null se o item já
// tinha resultado (ou saiu das etapas acompanhadas).
async function registrarResultado(
  { usuarioId, empresaId, editalId },
  { resultado, fonte },
) {
  // "antes" é a linha como estava: o UPDATE vê a versão anterior dela.
  const gravado = await database.query({
    text: `
      UPDATE funil SET
        resultado = $4,
        resultado_fonte = $5,
        resultado_em = now(),
        movido_por = CASE WHEN antes.etapa = 'resultado' THEN antes.movido_por ELSE 'shoyu' END,
        fonte = CASE WHEN antes.etapa = 'resultado' THEN antes.fonte ELSE $5 END,
        atualizado_em = CASE WHEN antes.etapa = 'resultado' THEN antes.atualizado_em ELSE now() END,
        etapa = 'resultado'
      FROM funil AS antes
      WHERE funil.usuario_id = $1 AND funil.empresa_id = $2 AND funil.edital_id = $3
        AND antes.usuario_id = funil.usuario_id
        AND antes.empresa_id = funil.empresa_id
        AND antes.edital_id = funil.edital_id
        AND antes.resultado IS NULL
        AND antes.etapa = ANY($6)
      RETURNING antes.etapa <> 'resultado' AS movido;
    `,
    values: [
      usuarioId,
      empresaId,
      editalId,
      resultado,
      fonte,
      ETAPAS_ACOMPANHADAS,
    ],
  });

  return gravado.rows[0] ?? null;
}

// A ordem das etapas antes do Resultado, para o Shoyu só andar para a
// frente.
const ORDEM_ATE_A_HABILITACAO = [
  "analisando",
  "documentos",
  "proposta_enviada",
  "disputa",
  "habilitacao",
];

// Guarda a fase que o Shoyu viu na sessão pública ("disputa" ou
// "habilitacao", issue #84) e move o edital para ela quando a fase muda,
// como quem moveu = Shoyu e a fonte. Como no Resultado, move uma vez só por
// fase: se a pessoa tirar o edital de lá, ele fica onde ela pôs. Nunca
// volta etapa, nem sai de Resultado ou de Descartados. Devolve { movido },
// ou null se a fase já era essa (ou o item não existe).
async function registrarFaseDaSessao(
  { usuarioId, empresaId, editalId },
  { fase, fonte },
) {
  const alvo = ORDEM_ATE_A_HABILITACAO.indexOf(fase);

  if (!["disputa", "habilitacao"].includes(fase)) {
    throw new ErroEtapaInvalida(fase);
  }

  const gravado = await database.query({
    text: `
      UPDATE funil SET
        fase_na_sessao = $4,
        fase_na_sessao_em = now(),
        etapa = CASE WHEN mover.sim THEN $4 ELSE funil.etapa END,
        movido_por = CASE WHEN mover.sim THEN 'shoyu' ELSE funil.movido_por END,
        fonte = CASE WHEN mover.sim THEN $5 ELSE funil.fonte END,
        atualizado_em = CASE WHEN mover.sim THEN now() ELSE funil.atualizado_em END
      FROM funil AS antes,
        LATERAL (
          SELECT coalesce(array_position($6::text[], antes.etapa) - 1 < $7, false) AS sim
        ) AS mover
      WHERE funil.usuario_id = $1 AND funil.empresa_id = $2 AND funil.edital_id = $3
        AND antes.usuario_id = funil.usuario_id
        AND antes.empresa_id = funil.empresa_id
        AND antes.edital_id = funil.edital_id
        AND antes.fase_na_sessao IS DISTINCT FROM $4
      RETURNING mover.sim AS movido;
    `,
    values: [
      usuarioId,
      empresaId,
      editalId,
      fase,
      fonte,
      ORDEM_ATE_A_HABILITACAO,
      alvo,
    ],
  });

  return gravado.rows[0] ?? null;
}

// O Shoyu enviou a Proposta na plataforma (issue #90): o edital vai para
// Proposta enviada, como quem moveu = Shoyu e a fonte. Entra no Funil se não
// estava; só anda para a frente (de Analisando ou Documentos) e nunca tira
// de Descartados. Devolve { movido }, ou null se o edital ficou onde estava.
async function registrarPropostaEnviada(
  { usuarioId, empresaId, editalId },
  { fonte },
) {
  const gravado = await database.query({
    text: `
      INSERT INTO funil
        (usuario_id, empresa_id, edital_id, etapa, movido_por, fonte)
      VALUES ($1, $2, $3, 'proposta_enviada', 'shoyu', $4)
      ON CONFLICT (usuario_id, empresa_id, edital_id) DO UPDATE
        SET etapa = 'proposta_enviada',
          movido_por = 'shoyu',
          fonte = EXCLUDED.fonte,
          atualizado_em = now()
        WHERE funil.etapa IN ('analisando', 'documentos')
      RETURNING true AS movido;
    `,
    values: [usuarioId, empresaId, editalId, fonte],
  });

  return gravado.rows[0] ?? null;
}

exports.registrarPropostaEnviada = registrarPropostaEnviada;
exports.registrarFaseDaSessao = registrarFaseDaSessao;
exports.ETAPAS = ETAPAS;
exports.ETAPAS_ACOMPANHADAS = ETAPAS_ACOMPANHADAS;
exports.semResultado = semResultado;
exports.registrarResultado = registrarResultado;
exports.ErroEtapaInvalida = ErroEtapaInvalida;
exports.listar = listar;
exports.mover = mover;
exports.remover = remover;
