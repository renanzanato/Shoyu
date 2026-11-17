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

const EXPRESSOES_POR_RAMO = RAMOS.map((ramo) => ({
  id: ramo.id,
  expressoes: ramo.palavras.map(expressaoDaPalavra),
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
  // O " | " separa os trechos, para uma palavra-chave de duas palavras não
  // casar com o fim de um trecho e o começo do outro.
  const conteudo = [objeto, ...itens.map(nomeDoItem)]
    .map(texto.normalizar)
    .join(" | ");

  const encontrados = EXPRESSOES_POR_RAMO.filter(({ expressoes }) =>
    expressoes.some((expressao) => expressao.test(conteudo)),
  ).map(({ id }) => id);

  return encontrados.length > 0 ? encontrados : [NAO_CLASSIFICADO.id];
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

exports.NAO_CLASSIFICADO = NAO_CLASSIFICADO;
exports.listar = listar;
exports.existe = existe;
exports.nome = nome;
exports.classificar = classificar;
exports.classificarEdital = classificarEdital;
