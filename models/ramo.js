const database = require("../infra/database.js");
const texto = require("./texto.js");

// A lista de ramos e as palavras-chave de cada um ficam em config/ramos.json,
// para poderem ser editadas sem mexer no código.
const RAMOS = require("../config/ramos.json");

// Ramo de quem não bateu com nenhuma palavra-chave. É melhor dizer que não
// sabemos do que chutar um ramo.
const NAO_CLASSIFICADO = { id: "nao_classificado", nome: "Não classificado" };

function listar() {
  return RAMOS;
}

function existe(id) {
  return id === NAO_CLASSIFICADO.id || RAMOS.some((ramo) => ramo.id === id);
}

function nome(id) {
  if (id === NAO_CLASSIFICADO.id) return NAO_CLASSIFICADO.nome;

  return RAMOS.find((ramo) => ramo.id === id)?.nome ?? null;
}

function escaparParaRegex(palavra) {
  return palavra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Expressão que acha a palavra-chave como palavra inteira, aceitando o plural
// simples ("luva" acha "luvas", "hospitalar" acha "hospitalares"), mas não um
// pedaço de outra palavra ("carne" não acha "carneiro").
function expressaoDaPalavra(palavra) {
  const normalizada = escaparParaRegex(texto.normalizar(palavra));

  return new RegExp(`(^|[^a-z0-9])${normalizada}(s|es)?($|[^a-z0-9])`);
}

// Uma palavra-chave é um texto ou { palavra, exceto }. As exceções servem
// para a palavra que tem mais de um sentido: "luva" é luva de mão, mas
// "luva de PVC" é conexão de cano. Se uma exceção aparece no mesmo trecho
// (o objeto ou o nome de um item), a palavra não vale naquele trecho.
function regraDaPalavra(chave) {
  const { palavra, exceto = [] } =
    typeof chave === "string" ? { palavra: chave } : chave;

  return {
    expressao: expressaoDaPalavra(palavra),
    excecoes: exceto.map(expressaoDaPalavra),
  };
}

function valeNoTrecho({ expressao, excecoes }, trecho) {
  return (
    expressao.test(trecho) && !excecoes.some((excecao) => excecao.test(trecho))
  );
}

const REGRAS_POR_RAMO = RAMOS.map((ramo) => ({
  id: ramo.id,
  regras: ramo.palavras.map(regraDaPalavra),
}));

const TAMANHO_MAXIMO_DO_NOME_DO_ITEM = 60;

// A descrição do item no PNCP costuma começar pelo nome do produto e seguir
// com a especificação ("BANHEIRO QUIMICO - Possui caixa de limpeza, porta
// papel higiênico..."). Só o começo diz do que o item se trata: uma palavra
// perdida na especificação não deve decidir o ramo.
function nomeDoItem(descricao) {
  if (typeof descricao !== "string") return "";

  const [antesDaEspecificacao] = descricao.split(/ - |[:;.]/);

  return antesDaEspecificacao.slice(0, TAMANHO_MAXIMO_DO_NOME_DO_ITEM);
}

// Diz os ramos de um edital a partir do objeto e das descrições dos itens.
// Devolve os ids dos ramos em que alguma palavra-chave aparece, na ordem da
// lista, ou ["nao_classificado"] quando nenhuma aparece.
function classificar({ objeto, itens = [] }) {
  // Cada trecho é testado sozinho: assim uma palavra-chave de duas palavras
  // não casa com o fim de um trecho e o começo do outro, e a exceção de um
  // item não apaga a palavra de outro.
  const trechos = [objeto, ...itens.map(nomeDoItem)].map(texto.normalizar);

  const encontrados = REGRAS_POR_RAMO.filter(({ regras }) =>
    regras.some((regra) =>
      trechos.some((trecho) => valeNoTrecho(regra, trecho)),
    ),
  ).map(({ id }) => id);

  return encontrados.length > 0 ? encontrados : [NAO_CLASSIFICADO.id];
}

// Diz se o item contradiz o ramo: o nome dele tem uma palavra-chave do ramo,
// mas junto de uma exceção dela ("luva" com "pvc" no ramo EPI). Item que só
// não tem palavra-chave do ramo não contradiz: apenas não confirma.
function contradizRamo(id, descricao) {
  const ramo = REGRAS_POR_RAMO.find((ramo) => ramo.id === id);

  if (!ramo) return false;

  const trecho = texto.normalizar(nomeDoItem(descricao));

  return ramo.regras.some(
    ({ expressao, excecoes }) =>
      expressao.test(trecho) &&
      excecoes.some((excecao) => excecao.test(trecho)),
  );
}

// O mapa de CNAE para ramos fica em config/cnaes.json, para poder ser editado
// sem mexer no código. Cada linha é um prefixo do código do CNAE (de 2 a 7
// dígitos: divisão, grupo, classe ou subclasse) e os ramos dele. Quando mais
// de uma linha casa, vale a do prefixo mais longo: assim uma subclasse pode
// ter ramos diferentes da classe, ou nenhum ("ramos": []).
const MAPA_DE_CNAES = [...require("../config/cnaes.json")].sort(
  (a, b) => b.cnae.length - a.cnae.length,
);

// A linha do mapa que vale para o CNAE, ou undefined se nenhuma casa.
function linhaDoCnae(codigo) {
  return MAPA_DE_CNAES.find((linha) => codigo.startsWith(linha.cnae));
}

// Diz os ramos de uma empresa (no formato do converter de infra/cnpj.js)
// pelo CNAE principal e pelos secundários. Devolve:
// - ramos: os ids, sem repetição, na ordem da lista de ramos.
// - cnaesSemRamo: os CNAEs da empresa que não estão no mapa, para quem for
//   completar o config/cnaes.json.
// - perguntarOQueVende: true quando a empresa ficou sem ramo. Pelo CNAE não
//   dá para saber o que ela vende; a Shoyu precisa perguntar.
function classificarEmpresa({ cnaePrincipalCodigo, cnaesSecundarios = [] }) {
  const codigos = [
    cnaePrincipalCodigo,
    ...cnaesSecundarios.map((cnae) => cnae.codigo),
  ].filter(Boolean);

  const encontrados = new Set();
  const cnaesSemRamo = [];

  for (const codigo of codigos) {
    const linha = linhaDoCnae(codigo);

    if (!linha) {
      cnaesSemRamo.push(codigo);
      continue;
    }

    for (const id of linha.ramos) encontrados.add(id);
  }

  const ramos = RAMOS.map((ramo) => ramo.id).filter((id) =>
    encontrados.has(id),
  );

  return { ramos, cnaesSemRamo, perguntarOQueVende: ramos.length === 0 };
}

// Classifica um edital salvo, com os itens que ele tem no banco, e grava o
// resultado na coluna ramos. Devolve os ramos.
async function classificarEdital(numeroControlePncp) {
  const resultado = await database.query({
    text: `
      SELECT
        editais.objeto_compra,
        coalesce(
          array_agg(itens.descricao) FILTER (WHERE itens.descricao IS NOT NULL),
          '{}'
        ) AS descricoes
      FROM editais
      LEFT JOIN itens ON itens.edital_id = editais.id
      WHERE editais.numero_controle_pncp = $1
      GROUP BY editais.id;
    `,
    values: [numeroControlePncp],
  });

  if (resultado.rowCount === 0) return null;

  const ramos = classificar({
    objeto: resultado.rows[0].objeto_compra,
    itens: resultado.rows[0].descricoes,
  });

  await database.query({
    text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
    values: [numeroControlePncp, ramos],
  });

  return ramos;
}

const TAMANHO_DO_LOTE = 500;

// Refaz os ramos de todos os editais já classificados, com as regras atuais
// de config/ramos.json. Serve para quando a lista de ramos ou de palavras
// muda: a coleta só classifica o edital quando busca os detalhes dele.
// Os ainda não classificados (ramos NULL) ficam para a coleta.
// Devolve { total, alterados }.
async function reclassificarTodos({ tamanhoDoLote = TAMANHO_DO_LOTE } = {}) {
  let total = 0;
  let alterados = 0;
  let ultimoId = null;

  for (;;) {
    // Em lotes, pelo id, para não trazer o banco inteiro de uma vez.
    const lote = await database.query({
      text: `
        WITH lote AS (
          SELECT id, objeto_compra, ramos
          FROM editais
          WHERE ramos IS NOT NULL
            AND ($1::uuid IS NULL OR id > $1::uuid)
          ORDER BY id
          LIMIT $2
        )
        SELECT
          lote.*,
          array(
            SELECT descricao
            FROM itens
            WHERE itens.edital_id = lote.id AND descricao IS NOT NULL
          ) AS descricoes
        FROM lote
        ORDER BY lote.id;
      `,
      values: [ultimoId, tamanhoDoLote],
    });

    if (lote.rowCount === 0) break;

    total += lote.rowCount;
    ultimoId = lote.rows.at(-1).id;

    const mudancas = lote.rows
      .map((linha) => ({
        id: linha.id,
        antes: linha.ramos,
        depois: classificar({
          objeto: linha.objeto_compra,
          itens: linha.descricoes,
        }),
      }))
      .filter(({ antes, depois }) => antes.join() !== depois.join());

    if (mudancas.length === 0) continue;

    // Os ramos vão como texto separado por vírgula: o pg não monta um array
    // de arrays com tamanhos diferentes. Id de ramo não tem vírgula.
    await database.query({
      text: `
        UPDATE editais
        SET ramos = string_to_array(novos.ramos, ',')
        FROM unnest($1::uuid[], $2::text[]) AS novos(id, ramos)
        WHERE editais.id = novos.id;
      `,
      values: [
        mudancas.map(({ id }) => id),
        mudancas.map(({ depois }) => depois.join()),
      ],
    });

    alterados += mudancas.length;
  }

  return { total, alterados };
}

exports.NAO_CLASSIFICADO = NAO_CLASSIFICADO;
exports.listar = listar;
exports.existe = existe;
exports.nome = nome;
exports.classificar = classificar;
exports.contradizRamo = contradizRamo;
exports.classificarEmpresa = classificarEmpresa;
exports.classificarEdital = classificarEdital;
exports.reclassificarTodos = reclassificarTodos;
