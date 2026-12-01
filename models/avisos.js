const database = require("../infra/database.js");
const email = require("../infra/email.js");
const { textoDoResultado } = require("./textos-do-resultado.js");

// O que o Shoyu avisa à empresa por conta própria (ADR 0003): só eventos com
// prazo ou resultado, nunca marketing. O primeiro é o resultado de um edital
// do Funil (models/resultado-no-pncp.js). Cada aviso aparece no painel e vai
// por e-mail para o Usuário que tem e-mail (o que entrou pelo Google).
//
// A chave é o evento: o mesmo evento nunca gera um segundo aviso, nem um
// segundo e-mail.

// Depois de tantas falhas, o e-mail daquele aviso desiste; o aviso continua
// no painel.
const TENTATIVAS_DE_EMAIL = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Guarda o aviso do resultado de um edital no Funil de um Usuário. Devolve
// true se ele é novo.
async function registrarResultado({
  usuarioId,
  empresaId,
  editalId,
  resultado,
  fonte,
  movido,
}) {
  const gravado = await database.query({
    text: `
      INSERT INTO avisos (usuario_id, empresa_id, edital_id, tipo, chave, dados)
      VALUES ($1, $2, $3, 'resultado', $4, $5)
      ON CONFLICT (usuario_id, empresa_id, chave) DO NOTHING
      RETURNING id;
    `,
    values: [
      usuarioId,
      empresaId,
      editalId,
      `resultado:${editalId}`,
      JSON.stringify({ resultado, fonte, movido }),
    ],
  });

  return gravado.rowCount > 0;
}

// O aviso como o painel e o e-mail mostram.
function paraResposta(linha) {
  return {
    id: linha.id,
    tipo: linha.tipo,
    edital_id: linha.edital_id,
    objeto_compra: linha.objeto_compra,
    orgao_razao_social: linha.orgao_razao_social,
    resultado: linha.dados.resultado,
    fonte: linha.dados.fonte,
    movido: Boolean(linha.dados.movido),
    criado_em: linha.criado_em,
    lido: linha.lido_em !== null,
  };
}

const COLUNAS = `
  avisos.*,
  editais.objeto_compra,
  editais.orgao_razao_social
`;

// { empresaId, avisos, nao_lidos } da empresa que o Usuário acompanha, do
// mais novo para o mais antigo. empresaId null: ainda não escolheu empresa.
async function listar(usuarioId) {
  const resultado = await database.query({
    text: `
      SELECT usuarios.empresa_id AS empresa_atual, ${COLUNAS}
      FROM usuarios
      LEFT JOIN avisos
        ON avisos.usuario_id = usuarios.id
        AND avisos.empresa_id = usuarios.empresa_id
      LEFT JOIN editais ON editais.id = avisos.edital_id
      WHERE usuarios.id = $1
      ORDER BY avisos.criado_em DESC, avisos.id;
    `,
    values: [usuarioId],
  });

  const empresaId = resultado.rows[0]?.empresa_atual ?? null;
  const avisos = resultado.rows.filter((linha) => linha.id).map(paraResposta);

  return {
    empresaId,
    avisos,
    nao_lidos: avisos.filter(({ lido }) => !lido).length,
  };
}

// Marca o aviso como lido. Devolve o aviso, ou null se ele não é da
// empresa que o Usuário acompanha.
async function marcarLido(usuarioId, avisoId) {
  if (typeof avisoId !== "string" || !UUID.test(avisoId)) return null;

  const resultado = await database.query({
    text: `
      WITH lido AS (
        UPDATE avisos
        SET lido_em = coalesce(avisos.lido_em, now())
        FROM usuarios
        WHERE avisos.id = $2
          AND usuarios.id = $1
          AND avisos.usuario_id = usuarios.id
          AND avisos.empresa_id = usuarios.empresa_id
        RETURNING avisos.*
      )
      SELECT lido.*, editais.objeto_compra, editais.orgao_razao_social
      FROM lido LEFT JOIN editais ON editais.id = lido.edital_id;
    `,
    values: [usuarioId, avisoId],
  });

  return resultado.rows[0] ? paraResposta(resultado.rows[0]) : null;
}

// O link que abre o painel neste aviso.
function linkDoAviso(id) {
  return new URL(`/app#aviso-${id}`, process.env.SHOYU_URL).href;
}

function mensagemDoResultado(aviso) {
  const edital = aviso.objeto_compra ?? "um edital do seu Funil";
  const orgao = aviso.orgao_razao_social
    ? ` (${aviso.orgao_razao_social})`
    : "";
  const { titulo, detalhe } = textoDoResultado(aviso);

  return {
    assunto: `Resultado no PNCP: ${titulo.toLowerCase()}`,
    texto: [
      `${titulo}: ${edital}${orgao}.`,
      detalhe,
      `Fonte: ${aviso.fonte}`,
      `Ver no painel: ${linkDoAviso(aviso.id)}`,
    ].join("\n\n"),
  };
}

// Manda por e-mail os avisos ainda não enviados dos Usuários que têm
// e-mail, até `limite`. Sem o provedor configurado, não tenta nada: o aviso
// fica só no painel. A falha conta uma tentativa e fica para a próxima
// rodada; o provedor recebe o id do aviso como chave, para uma repetição não
// virar um segundo e-mail. Devolve { enviados, falhas, sem_provedor,
// proximo, restantes }.
async function enviarEmails({ limite = 50, fetch } = {}) {
  if (!email.configurado()) {
    return {
      enviados: 0,
      falhas: 0,
      sem_provedor: true,
      proximo: null,
      restantes: 0,
    };
  }

  const condicao = `
    avisos.email_enviado_em IS NULL
    AND avisos.email_tentativas < ${TENTATIVAS_DE_EMAIL}
    AND usuarios.email IS NOT NULL
  `;
  const pendentes = await database.query({
    text: `
      SELECT ${COLUNAS}, usuarios.email
      FROM avisos
      JOIN usuarios ON usuarios.id = avisos.usuario_id
      LEFT JOIN editais ON editais.id = avisos.edital_id
      WHERE ${condicao}
      ORDER BY avisos.criado_em, avisos.id
      LIMIT $1;
    `,
    values: [limite],
  });

  let enviados = 0;
  let falhas = 0;

  for (const linha of pendentes.rows) {
    const aviso = paraResposta(linha);
    const { assunto, texto } = mensagemDoResultado(aviso);

    try {
      await email.enviar(
        { para: linha.email, assunto, texto, chave: `aviso-${aviso.id}` },
        { fetch },
      );
      await database.query({
        text: `
          UPDATE avisos
          SET email_enviado_em = now(), email_tentativas = email_tentativas + 1,
            email_erro = NULL
          WHERE id = $1;
        `,
        values: [aviso.id],
      });
      enviados++;
    } catch (erro) {
      await database.query({
        text: `
          UPDATE avisos
          SET email_tentativas = email_tentativas + 1, email_erro = $2
          WHERE id = $1;
        `,
        values: [aviso.id, erro.message],
      });
      falhas++;
    }
  }

  const restam = await database.query(`
    SELECT count(*)::int AS total
    FROM avisos JOIN usuarios ON usuarios.id = avisos.usuario_id
    WHERE ${condicao};
  `);
  const restantes = restam.rows[0].total;

  return {
    enviados,
    falhas,
    sem_provedor: false,
    proximo: restantes > 0 && enviados > 0 ? { continuar: true } : null,
    restantes,
  };
}

exports.registrarResultado = registrarResultado;
exports.listar = listar;
exports.marcarLido = marcarLido;
exports.enviarEmails = enviarEmails;
