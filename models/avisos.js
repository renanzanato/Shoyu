const database = require("../infra/database.js");
const email = require("../infra/email.js");
const whatsapp = require("../infra/whatsapp.js");
const { estadoDaConfiguracao } = require("./alerta-whatsapp.js");
const { textoDoResultado } = require("./textos-do-resultado.js");
const { textoDaSessao } = require("./textos-da-sessao.js");
const { textoDaSessaoPublica } = require("./textos-da-sessao-publica.js");

// O que o Shoyu avisa à empresa por conta própria (ADR 0003): só eventos com
// prazo ou resultado, nunca marketing: o resultado de um edital do Funil
// (models/resultado-no-pncp.js), a Sessão na plataforma que parou ou
// precisa da pessoa (models/sessao-na-plataforma.js, issue #98) e os
// eventos com prazo da sessão pública (models/sessao-publica.js, issue
// #70). Cada aviso aparece no painel e vai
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

// Guarda o aviso de que a Sessão na plataforma parou ou precisa da pessoa
// (issue #98). O evento é a mudança de estado (`chamouEm`, quando a sessão
// passou a esse estado): as conferências seguintes do painel não geram
// outro. `motivo` já vem escrito para a pessoa. Devolve true se ele é novo.
async function registrarSessao({
  usuarioId,
  empresaId,
  sessaoId,
  chamouEm,
  estado,
  motivo,
}) {
  const gravado = await database.query({
    text: `
      INSERT INTO avisos (usuario_id, empresa_id, tipo, chave, dados)
      VALUES ($1, $2, 'sessao', $3, $4)
      ON CONFLICT (usuario_id, empresa_id, chave) DO NOTHING
      RETURNING id;
    `,
    values: [
      usuarioId,
      empresaId,
      `sessao:${sessaoId}:${new Date(chamouEm).toISOString()}`,
      JSON.stringify({ estado, motivo }),
    ],
  });

  return gravado.rowCount > 0;
}

// Guarda o aviso de um evento da sessão pública de um edital (issue #70):
// `evento` é convocacao, recurso, inabilitacao ou prazo_vencido; `chave` é
// o evento na plataforma. `dados` leva o prazo, a pendência que a pessoa
// aprova e o resto do evento. Devolve true se ele é novo.
async function registrarSessaoPublica({
  usuarioId,
  empresaId,
  editalId,
  chave,
  evento,
  dados = {},
}) {
  const gravado = await database.query({
    text: `
      INSERT INTO avisos (usuario_id, empresa_id, edital_id, tipo, chave, dados)
      VALUES ($1, $2, $3, 'sessao_publica', $4, $5)
      ON CONFLICT (usuario_id, empresa_id, chave) DO NOTHING
      RETURNING id;
    `,
    values: [
      usuarioId,
      empresaId,
      editalId,
      `sessao_publica:${evento}:${chave}`,
      JSON.stringify({ evento, ...dados }),
    ],
  });

  return gravado.rowCount > 0;
}

// Troca o rascunho do aviso da mensagem do pregoeiro pelo texto que a
// pessoa aprovou e não saiu (o campo de resposta estava fechado, issue #85).
async function guardarSugestao(pendenciaId, texto) {
  await database.query({
    text: `
      UPDATE avisos
      SET dados = jsonb_set(dados, '{sugestao}', to_jsonb($2::text))
      WHERE tipo = 'sessao_publica' AND dados->>'pendencia_id' = $1;
    `,
    values: [pendenciaId, texto],
  });
}

// O aviso como o painel e o e-mail mostram.
function paraResposta(linha) {
  const comum = {
    id: linha.id,
    tipo: linha.tipo,
    criado_em: linha.criado_em,
    lido: linha.lido_em !== null,
  };

  if (linha.tipo === "sessao") {
    return { ...comum, estado: linha.dados.estado, motivo: linha.dados.motivo };
  }

  if (linha.tipo === "sessao_publica") {
    return {
      ...comum,
      edital_id: linha.edital_id,
      objeto_compra: linha.objeto_compra,
      orgao_razao_social: linha.orgao_razao_social,
      evento: linha.dados.evento,
      prazo: linha.dados.prazo ?? null,
      assunto: linha.dados.assunto ?? null,
      documentos: linha.dados.documentos ?? [],
      pendencia_id: linha.dados.pendencia_id ?? null,
      tipo_da_pendencia: linha.dados.tipo_da_pendencia ?? null,
      // A mensagem do pregoeiro e o rascunho da resposta (issue #85).
      mensagem: linha.dados.mensagem ?? null,
      sugestao: linha.dados.sugestao ?? null,
      fonte: linha.dados.fonte ?? null,
      // A Proposta que não saiu depois da abertura (issue #91).
      substituir: Boolean(linha.dados.substituir),
    };
  }

  return {
    ...comum,
    edital_id: linha.edital_id,
    objeto_compra: linha.objeto_compra,
    orgao_razao_social: linha.orgao_razao_social,
    resultado: linha.dados.resultado,
    fonte: linha.dados.fonte,
    movido: Boolean(linha.dados.movido),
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

function mensagemDaSessao(aviso) {
  const { titulo, detalhe } = textoDaSessao(aviso);

  return {
    assunto: titulo,
    texto: [detalhe, `Ver no painel: ${linkDoAviso(aviso.id)}`].join("\n\n"),
  };
}

function mensagemDaSessaoPublica(aviso) {
  const edital = aviso.objeto_compra ?? "um edital do seu Funil";
  const orgao = aviso.orgao_razao_social
    ? ` (${aviso.orgao_razao_social})`
    : "";
  const { titulo, prazo, restante, detalhe } = textoDaSessaoPublica(aviso);

  return {
    assunto: prazo ? `${titulo}: até ${prazo}` : titulo,
    texto: [
      prazo
        ? [`PRAZO: ${prazo} (horário de Brasília)`, restante]
            .filter(Boolean)
            .join(" ")
        : null,
      `${titulo}: ${edital}${orgao}.`,
      detalhe,
      `Ver e aprovar no painel: ${linkDoAviso(aviso.id)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

function mensagemDoAviso(aviso) {
  if (aviso.tipo === "sessao") return mensagemDaSessao(aviso);
  if (aviso.tipo === "sessao_publica") return mensagemDaSessaoPublica(aviso);

  return mensagemDoResultado(aviso);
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

  // Só da empresa que a pessoa acompanha agora: o painel não mostra o resto,
  // e o que a convocação pede aprovar some com a troca (models/empresa-do-usuario.js).
  const condicao = `
    avisos.empresa_id = usuarios.empresa_id
    AND avisos.email_enviado_em IS NULL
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
    const { assunto, texto } = mensagemDoAviso(aviso);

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

async function enviarWhatsApps() {
  const estado = estadoDaConfiguracao();
  if (!estado.configurado)
    return { enviados: 0, sem_provedor: true, faltando: estado.faltando };
  const pendentes = await database
    .query({
      text: "SELECT id, telefone, tipo, empresa, edital, detalhe FROM avisos WHERE telefone IS NOT NULL AND whatsapp_enviado_em IS NULL LIMIT 50",
    })
    .catch(() => ({ rows: [] }));
  let enviados = 0;
  for (const aviso of pendentes.rows) {
    const r = await whatsapp.enviarAlerta(aviso.telefone, aviso);
    if (r.enviado) enviados += 1;
  }
  return { enviados, sem_provedor: false };
}

exports.enviarWhatsApps = enviarWhatsApps;
exports.registrarResultado = registrarResultado;
exports.registrarSessao = registrarSessao;
exports.registrarSessaoPublica = registrarSessaoPublica;
exports.guardarSugestao = guardarSugestao;
exports.listar = listar;
exports.marcarLido = marcarLido;
exports.enviarEmails = enviarEmails;
