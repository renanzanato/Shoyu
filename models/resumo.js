// Resumo do edital com IA: transforma o objeto e os itens em um texto curto
// do que o edital compra. A IA só escreve o "o que compra" e a quantidade
// principal; valor, prazo e local vêm do banco, colocados pelo código, para
// a IA não ter como inventar número nem data.
const database = require("../infra/database.js");
const ia = require("../infra/ia.js");
const {
  ESQUEMA,
  INSTRUCOES,
  ITENS_NA_ENTRADA,
  entradaDoEdital,
  montarResumo,
  motivoDaRecusa,
  validarResposta,
} = require("./pedido-de-resumo.js");

// Espera antes de cada nova tentativa quando a IA recusa por limite (429).
const ESPERAS_DE_429_MS = [10_000, 30_000, 60_000];

// Hash do objeto e dos itens que vão para a IA, calculado no banco.
const HASH_DO_EDITAL = `
  encode(sha256(convert_to(
    coalesce(editais.objeto_compra, '') || E'\\n' || coalesce((
      SELECT string_agg(
        concat_ws(' | ', primeiros.numero_item, primeiros.descricao,
                  primeiros.quantidade, primeiros.unidade_medida),
        E'\\n' ORDER BY primeiros.numero_item
      )
      FROM (
        SELECT * FROM itens
        WHERE itens.edital_id = editais.id
        ORDER BY numero_item
        LIMIT ${ITENS_NA_ENTRADA}
      ) AS primeiros
    ), ''),
    'UTF8'
  )), 'hex')
`;

// Os editais abertos, com itens e arquivos já coletados, que não têm resumo
// da versão atual, do prazo mais próximo para o mais distante. Devolve os
// `limite` primeiros (com o hash atual) e quantos são ao todo.
//
// Calcular o hash de todos os editais abertos a cada execução levaria mais
// de um minuto. Por isso ele só é conferido onde pode ter mudado:
// - sem resumo_hash: pendente, sem precisar calcular;
// - com resumo_hash: só se os detalhes foram coletados de novo depois do
//   resumo (o edital mudou no PNCP e a coleta buscou os itens outra vez).
// O hash dos que vão para a IA é calculado no fim, só para os da página.
async function buscarPendentes({ limite, apenas }) {
  const resultado = await database.query({
    text: `
      WITH candidatos AS (
        SELECT
          editais.id, editais.objeto_compra, editais.orgao_razao_social,
          editais.unidade_municipio_nome, editais.unidade_uf_sigla,
          editais.valor_total_estimado, editais.data_encerramento_proposta,
          editais.resumo_hash,
          CASE WHEN editais.resumo_hash IS NOT NULL
            THEN ${HASH_DO_EDITAL}
          END AS hash_conferido
        FROM editais
        WHERE (editais.data_encerramento_proposta IS NULL
               OR editais.data_encerramento_proposta >= now())
          AND editais.detalhes_coletados_em IS NOT NULL
          AND (editais.resumo_hash IS NULL
               OR editais.resumo_gerado_em < editais.detalhes_coletados_em)
          AND ($1::text[] IS NULL OR editais.numero_controle_pncp = ANY($1))
      ),
      pendentes AS (
        SELECT *, count(*) OVER ()::int AS total
        FROM candidatos
        WHERE resumo_hash IS NULL OR resumo_hash <> hash_conferido
        ORDER BY data_encerramento_proposta ASC NULLS LAST, id
        LIMIT $2
      )
      SELECT pendentes.*, ${HASH_DO_EDITAL} AS hash
      FROM pendentes
      JOIN editais ON editais.id = pendentes.id
      ORDER BY pendentes.data_encerramento_proposta ASC NULLS LAST, pendentes.id;
    `,
    values: [apenas ?? null, limite],
  });

  return {
    editais: resultado.rows,
    total: resultado.rows[0]?.total ?? 0,
  };
}

async function itensDoEdital(editalId) {
  const resultado = await database.query({
    text: `
      SELECT numero_item, descricao, quantidade, unidade_medida
      FROM itens
      WHERE edital_id = $1
      ORDER BY numero_item
      LIMIT ${ITENS_NA_ENTRADA};
    `,
    values: [editalId],
  });

  return resultado.rows;
}

async function guardar(edital, resumo, modelo) {
  await database.query({
    text: `
      UPDATE editais
      SET resumo = $2, resumo_gerado_em = now(), resumo_modelo = $3,
          resumo_hash = $4
      WHERE id = $1;
    `,
    values: [
      edital.id,
      resumo === null ? null : JSON.stringify(resumo),
      modelo,
      edital.hash,
    ],
  });
}

// Pede à IA, tentando de novo quando ela recusa por limite (429). A espera
// cresce a cada tentativa (esperasDe429Ms), ou é a que a API pediu, se for
// maior. Esgotadas as tentativas, lança o ErroLimiteDaIa.
async function pedirComRepeticao(
  entrada,
  { esperar, esperasDe429Ms, instrucoes = INSTRUCOES },
) {
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await ia.gerarJson({
        instrucoes,
        entrada,
        esquema: ESQUEMA,
      });
    } catch (erro) {
      if (!(erro instanceof ia.ErroLimiteDaIa)) throw erro;
      if (tentativa >= esperasDe429Ms.length) throw erro;

      const pedida = (erro.segundosParaTentarDeNovo ?? 0) * 1000;

      await esperar(Math.max(esperasDe429Ms[tentativa], pedida));
    }
  }
}

function esperarDeVerdade(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Pede o resumo de um edital, com uma segunda chance se a resposta for
// recusada. Devolve { validada, modelo }; validada é null se as duas
// respostas foram recusadas. Lança os erros da IA (ver gerarPendentes).
async function resumirEdital(edital, { esperar, esperasDe429Ms }) {
  const entrada = entradaDoEdital(edital, await itensDoEdital(edital.id));

  let resposta = await pedirComRepeticao(entrada, { esperar, esperasDe429Ms });
  let validada = validarResposta(resposta.dados, entrada);

  // Recusada: uma segunda chance, dizendo à IA o que estava errado.
  if (validada === null) {
    const motivo = motivoDaRecusa(resposta.dados, entrada);

    resposta = await pedirComRepeticao(entrada, {
      esperar,
      esperasDe429Ms,
      instrucoes: `${INSTRUCOES}\n\nSua resposta anterior foi recusada: ${motivo} Responda de novo seguindo as regras.`,
    });
    validada = validarResposta(resposta.dados, entrada);
  }

  return { validada, modelo: resposta.modelo };
}

// Gera os resumos pendentes, até `limite` por execução, com até
// `simultaneos` pedidos à IA ao mesmo tempo. Devolve
// { gerados, pulados, comErro }:
// - gerados: resumos novos guardados;
// - comErro: a IA respondeu fora do formato duas vezes (na segunda, já
//   sabendo o motivo da recusa; o edital fica sem resumo e só é tentado de
//   novo se mudar) ou estava fora do ar (tenta na próxima);
// - pulados: os que ficaram para a próxima execução (limite atingido, ou a
//   IA recusou por limite mesmo depois de esperar).
// Quando a IA para de atender, nenhum pedido novo começa; os que já estavam
// em andamento terminam. Sem a IA configurada, não faz nada. `apenas`
// restringe a uma lista de numero_controle_pncp.
async function gerarPendentes({
  limite = 50,
  pausaMs = 0,
  simultaneos = 5,
  esperar = esperarDeVerdade,
  esperasDe429Ms = ESPERAS_DE_429_MS,
  apenas,
} = {}) {
  const contagem = { gerados: 0, pulados: 0, comErro: 0 };

  if (!ia.configurada() || limite <= 0) return contagem;

  const pendentes = await buscarPendentes({ limite, apenas });
  const fila = [...pendentes.editais];
  let iaParou = false;

  // Cada trabalhador pega o próximo edital da fila até ela acabar ou a IA
  // parar de atender.
  async function trabalhador() {
    for (let primeiro = true; fila.length > 0 && !iaParou; primeiro = false) {
      if (!primeiro && pausaMs > 0) await esperar(pausaMs);
      if (iaParou) return;

      const edital = fila.shift();

      if (edital === undefined) return;

      let resultado;

      try {
        resultado = await resumirEdital(edital, { esperar, esperasDe429Ms });
      } catch (erro) {
        // Qualquer erro para os outros trabalhadores. Erro da IA (fora do ar
        // ou limite): o resto fica para a próxima execução. Outro erro sobe.
        iaParou = true;

        if (erro instanceof ia.ErroIaIndisponivel) contagem.comErro++;
        else if (!(erro instanceof ia.ErroLimiteDaIa)) throw erro;

        return;
      }

      if (resultado.validada === null) {
        // Guarda o hash sem resumo: o edital não é pedido de novo até mudar.
        await guardar(edital, null, resultado.modelo);
        contagem.comErro++;
        continue;
      }

      await guardar(
        edital,
        montarResumo(resultado.validada, edital),
        resultado.modelo,
      );
      contagem.gerados++;
    }
  }

  const quantos = Math.max(1, Math.min(simultaneos, fila.length));

  await Promise.all(Array.from({ length: quantos }, trabalhador));

  contagem.pulados = pendentes.total - contagem.gerados - contagem.comErro;

  return contagem;
}

// Quantos editais cada pedido resume: os de uma página da busca.
const POR_PEDIDO_NO_MAXIMO = 20;

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Resume os editais pedidos (ids) que ainda não têm resumo, e só eles: é o
// que a página chama para os editais que aparecem na tela depois da busca
// por CNPJ. A coleta não resume nada. Até POR_PEDIDO_NO_MAXIMO ids (o resto
// fica de fora), com até `simultaneos` pedidos à IA ao mesmo tempo. Quando
// a IA recusa por limite, não espera: a pessoa está olhando a tela, e o
// edital fica com o objeto original.
// Devolve { [id]: resumo ou null } dos ids que existem. Id inválido ou
// inexistente é ignorado. Sem a IA configurada, devolve o que já houver.
async function resumirEditais(
  ids,
  { simultaneos = 5, esperar, pausaMs = 0, esperasDe429Ms = [], limite } = {},
) {
  const validos = [...new Set(Array.isArray(ids) ? ids : [])]
    .filter((id) => typeof id === "string" && FORMATO_DE_UUID.test(id))
    .slice(0, POR_PEDIDO_NO_MAXIMO);

  if (validos.length === 0) return {};

  const encontrados = await database.query({
    text: "SELECT id, numero_controle_pncp FROM editais WHERE id = ANY($1::uuid[]);",
    values: [validos],
  });

  if (encontrados.rowCount === 0) return {};

  await gerarPendentes({
    apenas: encontrados.rows.map((linha) => linha.numero_controle_pncp),
    limite: limite ?? encontrados.rowCount,
    pausaMs,
    simultaneos,
    esperasDe429Ms,
    ...(esperar ? { esperar } : {}),
  });

  const resultado = await database.query({
    text: "SELECT id, resumo FROM editais WHERE id = ANY($1::uuid[]);",
    values: [validos],
  });
  const porId = new Map(
    resultado.rows.map((linha) => [linha.id, linha.resumo ?? null]),
  );

  return Object.fromEntries(
    validos.filter((id) => porId.has(id)).map((id) => [id, porId.get(id)]),
  );
}

exports.POR_PEDIDO_NO_MAXIMO = POR_PEDIDO_NO_MAXIMO;
exports.resumirEditais = resumirEditais;
