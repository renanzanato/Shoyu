const crypto = require("node:crypto");
const database = require("../infra/database.js");
const comprasGov = require("../infra/compras-gov.js");
const avisos = require("./avisos.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const funil = require("./funil.js");
const kit = require("./kit.js");
const prontidao = require("./prontidao.js");
const sessaoNaPlataforma = require("./sessao-na-plataforma.js");

// O Shoyu acompanha a sessão pública (issue #70, ADR 0003). Logado como a
// empresa, pela Sessão na plataforma, ele lê cada edital do Funil em
// Proposta enviada, Disputa ou Habilitação em que ela participa no
// Compras.gov.br (infra/compras-gov.js):
//
// - a fase move o Funil para Disputa e Habilitação (#84), com a fonte;
// - o chat do pregoeiro fica no edital, sem repetir. O fornecedor só lê o
//   chat (Manual do Fornecedor, dez/2022): responder ficou de fora (#85);
// - a convocação de anexo vira Aviso com o prazo e os documentos pedidos que
//   a empresa tem em dia no Shoyu; o anexo só sai com o "aprovo" (#86);
// - a janela de intenção de recurso vira Aviso com o prazo; a intenção só
//   é registrada quando a pessoa manda, com o motivo dela (#87);
// - a inabilitação vira Aviso.
//
// Prazo vencido bloqueia o envio e avisa. Falha no meio para a sessão e
// chama a pessoa (models/sessao-na-plataforma.js): o Shoyu não repete nada
// no escuro.

// As etapas em que o edital é lido na sessão pública.
const ETAPAS_LIDAS = ["proposta_enviada", "disputa", "habilitacao"];
// Uma empresa lida há menos disto fica para a próxima rodada (o cron roda a
// cada 5 minutos).
const INTERVALO_ENTRE_LEITURAS = "3 minutes";
const MAXIMO_DO_MOTIVO = 2000;

// O documento da empresa que cada pedido do pregoeiro quer, pelo texto.
const PEDIDOS = [
  ["certidao_trabalhista", /trabalhist|cndt/],
  ["certidao_fgts", /fgts|\bcrf\b/],
  ["certidao_falencia", /falencia|recuperacao judicial/],
  ["certidao_estadual", /estadua/],
  ["certidao_municipal", /municipa/],
  ["certidao_federal", /federal|receita|pgfn|uniao/],
  ["balanco", /balanco|demonstra/],
  ["contrato_social", /contrato social|estatuto|ccmei|ato constitutivo/],
  ["atestado_capacidade", /atestado/],
];

// `conflito`: o pedido está certo, mas não dá agora (já enviada, sem a
// sessão); senão, o pedido está errado.
class ErroDaPendencia extends Error {
  constructor(message, { conflito = false } = {}) {
    super(message);
    this.name = "ErroDaPendencia";
    this.conflito = conflito;
  }
}

class ErroPrazoVencido extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroPrazoVencido";
  }
}

function semAcento(texto) {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function resumo(...partes) {
  return crypto
    .createHash("sha256")
    .update(partes.join("\u0000"))
    .digest("hex")
    .slice(0, 32);
}

// A etapa do Funil que a fase da tela quer dizer, ou null (antes da
// disputa, ou já encerrada: o Resultado vem pelo PNCP).
function etapaDaFase(fase) {
  const texto = semAcento(fase);

  if (/aguardando (a )?disputa|divulgad|encerrad|homologad/.test(texto)) {
    return null;
  }

  if (/habilita|julgamento|aceita|admissibilidade|recurso/.test(texto)) {
    return "habilitacao";
  }

  if (/disputa|etapa (aberta|fechada)|lance/.test(texto)) return "disputa";

  return null;
}

function tipoDoPedido(pedido) {
  const texto = semAcento(pedido);

  return PEDIDOS.find(([, padrao]) => padrao.test(texto))?.[0] ?? null;
}

// Os pedidos da convocação, cada um com o documento da empresa e se ela o
// tem em dia no Shoyu.
function documentosPedidos(pedidos, emDia) {
  return pedidos.map((pedido) => {
    const tipo = tipoDoPedido(pedido);

    return {
      pedido,
      tipo,
      nome: tipo ? prontidao.DOCUMENTOS[tipo].nome : null,
      tem: Boolean(tipo && emDia.has(tipo)),
    };
  });
}

function pendenciaParaResposta(linha) {
  return {
    id: linha.id,
    edital_id: linha.edital_id,
    tipo: linha.tipo,
    prazo: linha.prazo,
    estado: linha.estado,
    assunto: linha.dados.assunto ?? null,
    documentos: linha.dados.documentos ?? [],
    aprovado: linha.aprovado,
    aprovada_em: linha.aprovada_em,
    enviada_em: linha.enviada_em,
  };
}

// --- Prazo vencido -----------------------------------------------------------

async function avisarVencida(linha) {
  await avisos.registrarSessaoPublica({
    usuarioId: linha.usuario_id,
    empresaId: linha.empresa_id,
    editalId: linha.edital_id,
    chave: linha.id,
    evento: "prazo_vencido",
    dados: {
      prazo: linha.prazo,
      assunto: linha.dados.assunto ?? null,
      pendencia_id: linha.id,
      tipo_da_pendencia: linha.tipo,
    },
  });
}

// As pendências abertas com o prazo passado ficam vencidas, com um aviso.
async function vencerAtrasadas() {
  const vencidas = await database.query(`
    UPDATE pendencias_na_sessao SET estado = 'vencida'
    WHERE estado = 'aberta' AND prazo < now()
    RETURNING *;
  `);

  for (const linha of vencidas.rows) await avisarVencida(linha);

  return vencidas.rowCount;
}

// --- Leitura -----------------------------------------------------------------

async function guardarMensagens(dono, mensagens) {
  let novas = 0;

  for (const mensagem of mensagens) {
    const gravada = await database.query({
      text: `
        INSERT INTO mensagens_na_sessao
          (usuario_id, empresa_id, edital_id, chave, autor, texto, enviada_em, para_a_empresa)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (usuario_id, empresa_id, edital_id, chave) DO NOTHING;
      `,
      values: [
        dono.usuarioId,
        dono.empresaId,
        dono.editalId,
        resumo(mensagem.autor, mensagem.hora ?? "", mensagem.texto),
        mensagem.autor,
        mensagem.texto,
        mensagem.hora,
        mensagem.para_a_empresa,
      ],
    });
    novas += gravada.rowCount;
  }

  return novas;
}

// Guarda a pendência do evento. O prazo da plataforma é o que vale: se ela
// prorrogou (IN 73, art. 29, § 3º), a pendência aberta ganha o prazo novo, e
// a vencida reabre. Devolve a linha se ela é nova ou ganhou um prazo novo
// (merece outro aviso), ou null.
async function guardarPendencia(dono, { tipo, chave, prazo, dados }) {
  const gravada = await database.query({
    text: `
      INSERT INTO pendencias_na_sessao
        (usuario_id, empresa_id, edital_id, tipo, chave, prazo, dados)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (usuario_id, empresa_id, chave) DO UPDATE
        SET prazo = EXCLUDED.prazo, estado = 'aberta'
        WHERE pendencias_na_sessao.estado IN ('aberta', 'vencida')
          AND pendencias_na_sessao.prazo < EXCLUDED.prazo
      RETURNING *;
    `,
    values: [
      dono.usuarioId,
      dono.empresaId,
      dono.editalId,
      tipo,
      chave,
      prazo,
      JSON.stringify(dados),
    ],
  });

  return gravada.rows[0] ?? null;
}

// Grava o que o Shoyu leu de um edital. Devolve as contagens.
async function aplicar(dono, leitura, { fonte, emDia }) {
  const contagem = { movidos: 0, mensagens: 0, avisos: 0 };
  const etapa = etapaDaFase(leitura.fase);

  if (etapa) {
    const movido = await funil.registrarFaseDaSessao(dono, {
      fase: etapa,
      fonte,
    });
    if (movido?.movido) contagem.movidos++;
  }

  contagem.mensagens = await guardarMensagens(dono, leitura.mensagens);

  if (leitura.situacao && /inabilitad/.test(semAcento(leitura.situacao))) {
    const novo = await avisos.registrarSessaoPublica({
      ...dono,
      chave: `${dono.editalId}`,
      evento: "inabilitacao",
      dados: { fonte },
    });
    if (novo) contagem.avisos++;
  }

  const eventos = [];

  if (leitura.convocacao) {
    const { assunto, prazo, pedidos } = leitura.convocacao;
    eventos.push({
      tipo: "convocacao",
      chave: `convocacao:${leitura.compra}:${resumo(assunto, ...pedidos)}`,
      prazo,
      dados: {
        assunto,
        pedidos,
        documentos: documentosPedidos(pedidos, emDia),
        endereco: leitura.endereco,
      },
    });
  }

  if (leitura.recurso) {
    eventos.push({
      tipo: "recurso",
      chave: `recurso:${leitura.compra}:${leitura.recurso.prazo}`,
      prazo: leitura.recurso.prazo,
      dados: { endereco: leitura.endereco },
    });
  }

  for (const evento of eventos) {
    // Evento que já chega vencido não vira pendência: nada a aprovar.
    if (new Date(evento.prazo).getTime() <= Date.now()) continue;

    const nova = await guardarPendencia(dono, evento);

    if (!nova) continue;

    // Um prazo novo (a prorrogação) é outro evento: outro aviso.
    await avisos.registrarSessaoPublica({
      ...dono,
      chave: `${nova.id}:${new Date(evento.prazo).toISOString()}`,
      evento: evento.tipo,
      dados: {
        prazo: evento.prazo,
        assunto: evento.dados.assunto ?? null,
        documentos: evento.dados.documentos ?? [],
        pendencia_id: nova.id,
        tipo_da_pendencia: evento.tipo,
        fonte,
      },
    });
    contagem.avisos++;
  }

  return contagem;
}

const CONDICAO_DAS_EMPRESAS = `
  sessoes.estado = 'pronta'
  AND (sessoes.sessao_publica_lida_em IS NULL
    OR sessoes.sessao_publica_lida_em < now() - interval '${INTERVALO_ENTRE_LEITURAS}')
  AND EXISTS (
    SELECT 1 FROM funil JOIN editais ON editais.id = funil.edital_id
    WHERE funil.usuario_id = sessoes.usuario_id
      AND funil.empresa_id = sessoes.empresa_id
      AND funil.etapa = ANY($1)
      AND editais.link_sistema_origem LIKE '%compra=%'
  )
`;

async function lerEmpresa(sessao) {
  const itens = await database.query({
    text: `
      SELECT funil.edital_id, editais.link_sistema_origem
      FROM funil JOIN editais ON editais.id = funil.edital_id
      WHERE funil.usuario_id = $1 AND funil.empresa_id = $2
        AND funil.etapa = ANY($3);
    `,
    values: [sessao.usuario_id, sessao.empresa_id, ETAPAS_LIDAS],
  });
  const editaisDaCompra = new Map();

  for (const item of itens.rows) {
    const compra = comprasGov.compraDoLink(item.link_sistema_origem);
    if (compra) editaisDaCompra.set(compra, item);
  }

  const contagem = { editais: 0, movidos: 0, mensagens: 0, avisos: 0 };

  if (editaisDaCompra.size === 0) return contagem;

  const operacao = await sessaoNaPlataforma.operar(
    {
      usuarioId: sessao.usuario_id,
      empresaId: sessao.empresa_id,
      cnpj: sessao.cnpj,
    },
    (pagina, registrar, { cpf }) =>
      comprasGov.lerSessaoPublica(pagina, {
        compras: [...editaisDaCompra.keys()],
        cnpj: sessao.cnpj,
        cpf,
        registrar,
      }),
  );

  if (!operacao.feito) return contagem;

  const emDia = await kit.emDiaParaAnexar(sessao.usuario_id, {
    id: sessao.empresa_id,
    cnpj: sessao.cnpj,
  });

  for (const leitura of operacao.retorno) {
    const item = editaisDaCompra.get(leitura.compra);
    const dono = {
      usuarioId: sessao.usuario_id,
      empresaId: sessao.empresa_id,
      editalId: item.edital_id,
    };
    const feito = await aplicar(dono, leitura, {
      fonte: item.link_sistema_origem,
      emDia,
    });
    contagem.editais++;
    contagem.movidos += feito.movidos;
    contagem.mensagens += feito.mensagens;
    contagem.avisos += feito.avisos;
  }

  return contagem;
}

// Uma rodada do cron (`modo=sessao-publica`): lê a sessão pública das
// empresas com a Sessão na plataforma pronta e edital em Proposta enviada,
// Disputa ou Habilitação, até `limite` empresas, as que esperam há mais
// tempo primeiro. Antes, vence as pendências com o prazo passado. Devolve
// { empresas, editais, movidos, mensagens, avisos, vencidas, proximo,
// restantes }.
async function acompanhar({ limite = 10 } = {}) {
  const vencidas = await vencerAtrasadas();
  const escolhidas = await database.query({
    text: `
      SELECT sessoes.usuario_id, sessoes.empresa_id, empresas.cnpj
      FROM sessoes_na_plataforma AS sessoes
      JOIN empresas ON empresas.id = sessoes.empresa_id
      WHERE ${CONDICAO_DAS_EMPRESAS}
      ORDER BY sessoes.sessao_publica_lida_em NULLS FIRST
      LIMIT $2;
    `,
    values: [ETAPAS_LIDAS, limite],
  });
  const total = {
    empresas: 0,
    editais: 0,
    movidos: 0,
    mensagens: 0,
    avisos: 0,
    vencidas,
  };

  for (const sessao of escolhidas.rows) {
    // Marca antes: uma empresa que falha não segura as outras.
    await database.query({
      text: `
        UPDATE sessoes_na_plataforma SET sessao_publica_lida_em = now()
        WHERE usuario_id = $1 AND empresa_id = $2 AND estado <> 'revogada';
      `,
      values: [sessao.usuario_id, sessao.empresa_id],
    });
    const feito = await lerEmpresa(sessao);
    total.empresas++;
    total.editais += feito.editais;
    total.movidos += feito.movidos;
    total.mensagens += feito.mensagens;
    total.avisos += feito.avisos;
  }

  const restam = await database.query({
    text: `
      SELECT count(*)::int AS total FROM sessoes_na_plataforma AS sessoes
      WHERE ${CONDICAO_DAS_EMPRESAS};
    `,
    values: [ETAPAS_LIDAS],
  });
  const restantes = restam.rows[0].total;

  return {
    ...total,
    proximo: restantes > 0 && total.empresas > 0 ? { continuar: true } : null,
    restantes,
  };
}

// --- O que o painel mostra ---------------------------------------------------

// { mensagens, pendencias } do edital na empresa que o Usuário acompanha:
// as mensagens do chat, da mais antiga para a mais nova, e as pendências,
// da mais nova para a mais antiga.
async function doEdital(usuarioId, editalId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const valores = [usuarioId, empresa.id, editalId];
  const mensagens = await database.query({
    text: `
      SELECT autor, texto, enviada_em, para_a_empresa, lida_em
      FROM mensagens_na_sessao
      WHERE usuario_id = $1 AND empresa_id = $2 AND edital_id = $3
      ORDER BY lida_em, id;
    `,
    values: valores,
  });
  const pendencias = await database.query({
    text: `
      SELECT * FROM pendencias_na_sessao
      WHERE usuario_id = $1 AND empresa_id = $2 AND edital_id = $3
      ORDER BY criada_em DESC, id;
    `,
    values: valores,
  });

  return {
    mensagens: mensagens.rows,
    pendencias: pendencias.rows.map(pendenciaParaResposta),
  };
}

// --- Aprovação ---------------------------------------------------------------

function validarAprovacao(linha, { documentos, motivo }) {
  if (linha.tipo === "convocacao") {
    const disponiveis = new Set(
      (linha.dados.documentos ?? [])
        .filter((documento) => documento.tem)
        .map((documento) => documento.tipo),
    );

    if (
      !Array.isArray(documentos) ||
      documentos.length === 0 ||
      documentos.some((tipo) => !disponiveis.has(tipo))
    ) {
      throw new ErroDaPendencia(
        "Aprove ao menos um dos documentos pedidos que o Shoyu tem em dia.",
      );
    }

    return { documentos: [...new Set(documentos)] };
  }

  const texto = typeof motivo === "string" ? motivo.trim() : "";

  if (texto === "" || texto.length > MAXIMO_DO_MOTIVO) {
    throw new ErroDaPendencia(
      `Escreva o motivo do recurso (até ${MAXIMO_DO_MOTIVO} letras): o Shoyu não escreve por você.`,
    );
  }

  return { motivo: texto };
}

const MENSAGENS_DO_ESTADO = {
  enviando: "O Shoyu está enviando isso agora.",
  enviada: "Isso já foi enviado.",
  vencida: "O prazo acabou: o Shoyu não envia depois do prazo.",
  falhou:
    "O envio parou no meio. O Shoyu não repete no escuro: confira na plataforma.",
};

async function voltarAAberta(id) {
  await database.query({
    text: `
      UPDATE pendencias_na_sessao
      SET estado = 'aberta', aprovado = NULL, aprovada_em = NULL
      WHERE id = $1 AND estado = 'enviando';
    `,
    values: [id],
  });
}

async function terminar(id, estado) {
  const resultado = await database.query({
    text: `
      UPDATE pendencias_na_sessao
      SET estado = $2,
        enviada_em = CASE WHEN $2 = 'enviada' THEN now() ELSE enviada_em END
      WHERE id = $1
      RETURNING *;
    `,
    values: [id, estado],
  });

  return resultado.rows[0];
}

// O "aprovo" da pessoa a uma pendência da empresa que ela acompanha: na
// convocação, `documentos` (os tipos aprovados, entre os pedidos que o
// Shoyu tem em dia); no recurso, `motivo` (escrito por ela). Só então o
// Shoyu age na plataforma, uma vez só. Devolve a pendência (estado enviada,
// ou falhou se a sessão parou no meio), ou null se ela não é da empresa.
// Lança ErroDaPendencia (pedido inválido, ou já enviada, ou sem sessão) e
// ErroPrazoVencido (o prazo passou: nada sai, e o Shoyu avisa).
async function aprovar(usuarioId, pendenciaId, pedido = {}) {
  if (
    typeof pendenciaId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(pendenciaId)
  ) {
    return null;
  }

  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const encontrada = await database.query({
    text: `
      SELECT * FROM pendencias_na_sessao
      WHERE id = $1 AND usuario_id = $2 AND empresa_id = $3;
    `,
    values: [pendenciaId, usuarioId, empresa.id],
  });
  const linha = encontrada.rows[0];

  if (!linha) return null;

  if (linha.estado === "aberta" && new Date(linha.prazo) <= new Date()) {
    await avisarVencida(await terminar(linha.id, "vencida"));
    throw new ErroPrazoVencido(MENSAGENS_DO_ESTADO.vencida);
  }

  if (linha.estado === "vencida") {
    throw new ErroPrazoVencido(MENSAGENS_DO_ESTADO.vencida);
  }

  if (linha.estado !== "aberta") {
    throw new ErroDaPendencia(MENSAGENS_DO_ESTADO[linha.estado], {
      conflito: true,
    });
  }

  const aprovado = validarAprovacao(linha, pedido);
  let arquivos = [];

  if (linha.tipo === "convocacao") {
    const emDia = await kit.emDiaParaAnexar(usuarioId, empresa);
    arquivos = aprovado.documentos.map((tipo) => emDia.get(tipo));

    if (arquivos.some((arquivo) => !arquivo)) {
      throw new ErroDaPendencia(
        "Um documento aprovado não está mais em dia no Shoyu: confira a aba Documentos.",
      );
    }
  }

  // Só uma aprovação passa daqui: a outra, ao mesmo tempo, encontra o
  // estado já mudado.
  const tomada = await database.query({
    text: `
      UPDATE pendencias_na_sessao
      SET estado = 'enviando', aprovado = $2, aprovada_em = now()
      WHERE id = $1 AND estado = 'aberta' AND prazo > now()
      RETURNING *;
    `,
    values: [linha.id, JSON.stringify(aprovado)],
  });

  if (!tomada.rows[0]) {
    throw new ErroDaPendencia(MENSAGENS_DO_ESTADO.enviando, {
      conflito: true,
    });
  }

  const endereco = linha.dados.endereco;
  const operacao = await sessaoNaPlataforma.operar(
    { usuarioId, empresaId: empresa.id, cnpj: empresa.cnpj },
    (pagina, registrar, { cpf }) =>
      linha.tipo === "convocacao"
        ? comprasGov.anexar(pagina, {
            endereco,
            cnpj: empresa.cnpj,
            cpf,
            arquivos,
            registrar,
          })
        : comprasGov.registrarIntencaoDeRecurso(pagina, {
            endereco,
            cnpj: empresa.cnpj,
            cpf,
            motivo: aprovado.motivo,
            registrar,
          }),
  );

  if (!operacao.feito && operacao.motivo !== "parou") {
    // Nada foi tentado na plataforma: a pessoa pode aprovar de novo.
    await voltarAAberta(linha.id);
    throw new ErroDaPendencia(
      operacao.motivo === "ocupada"
        ? "O Shoyu está usando a plataforma agora. Aprove de novo em instantes."
        : "O Shoyu não está conectado ao Compras.gov.br: entre na aba Acesso e aprove de novo.",
      { conflito: true },
    );
  }

  if (!operacao.feito) {
    return pendenciaParaResposta(await terminar(linha.id, "falhou"));
  }

  if (operacao.retorno === "prazo_encerrado") {
    await avisarVencida(await terminar(linha.id, "vencida"));
    throw new ErroPrazoVencido(
      "A plataforma disse que o prazo acabou: nada foi enviado.",
    );
  }

  return pendenciaParaResposta(await terminar(linha.id, "enviada"));
}

module.exports = {
  acompanhar,
  doEdital,
  aprovar,
  ErroDaPendencia,
  ErroPrazoVencido,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
