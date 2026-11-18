// Nota de encaixe de um edital com uma empresa, de 0 a 100. Só funções
// puras: nada de banco nem de HTTP. Os pesos ficam em config/encaixe.json:
//
// | Critério                                               | Pontos            |
// | ------------------------------------------------------ | ----------------- |
// | Algum ramo da empresa é ramo do edital                  | ramo              |
// | Palavras-chave da empresa no objeto ou nos itens        | palavras, na      |
// |                                                         | proporção achada  |
// | Mesmo município / mesma UF / outra UF                   | localizacao       |
// | Prazo: diasViaveis ou mais / menos que isso / sem prazo | prazo             |
const texto = require("./texto.js");
const PESOS = require("../config/encaixe.json");

const UM_DIA_MS = 24 * 60 * 60 * 1000;

// Confere os pesos ao carregar: um peso errado no arquivo apareceria como
// notas estranhas, longe da causa.
function conferirPesos(pesos) {
  const folhas = {
    ramo: pesos.ramo,
    palavras: pesos.palavras,
    "localizacao.municipio": pesos.localizacao.municipio,
    "localizacao.uf": pesos.localizacao.uf,
    "prazo.viavel": pesos.prazo.viavel,
    "prazo.curto": pesos.prazo.curto,
  };

  for (const [nome, valor] of Object.entries(folhas)) {
    if (!Number.isInteger(valor)) {
      throw new Error(`Peso não inteiro em config/encaixe.json: ${nome}.`);
    }

    if (valor < 0) {
      throw new Error(`Peso negativo em config/encaixe.json: ${nome}.`);
    }
  }

  const maximo =
    pesos.ramo +
    pesos.palavras +
    Math.max(pesos.localizacao.municipio, pesos.localizacao.uf) +
    Math.max(pesos.prazo.viavel, pesos.prazo.curto);

  if (maximo > 100) {
    throw new Error(
      `Os pesos de config/encaixe.json somam ${maximo}; o máximo é 100.`,
    );
  }
}

conferirPesos(PESOS);

// Uma palavra-chave vale num trecho quando todas as palavras dela aparecem
// nele, inteiras ("luva nitrílica" vale em "luvas nitrílicas").
function valeNoTrecho(palavraChave, trecho) {
  const normalizado = texto.normalizar(trecho);
  const partes = texto.normalizar(palavraChave).split(" ").filter(Boolean);

  return (
    partes.length > 0 &&
    partes.every((parte) => texto.expressaoDaPalavra(parte).test(normalizado))
  );
}

// Onde cada palavra-chave aparece no edital:
// - noObjeto: as palavras que estão no objeto;
// - nosItens: para cada palavra que está em algum item, o primeiro item.
function palavrasNoEdital(palavrasChave, { objeto_compra, itens = [] }) {
  const palavras = [...new Set(palavrasChave.map((p) => p.trim()))].filter(
    Boolean,
  );

  const noObjeto = palavras.filter((palavra) =>
    valeNoTrecho(palavra, objeto_compra),
  );

  const nosItens = [];

  for (const palavra of palavras) {
    const item = (itens ?? []).find((item) =>
      valeNoTrecho(palavra, item.descricao),
    );

    if (item) {
      nosItens.push({
        palavra,
        numero_item: item.numero_item,
        descricao: item.descricao,
      });
    }
  }

  return { noObjeto, nosItens };
}

function pontosDeRamo(empresa, edital) {
  const doEdital = edital.ramos ?? [];
  const bate = (empresa.ramos ?? []).some((id) => doEdital.includes(id));

  return bate ? PESOS.ramo : 0;
}

function pontosDePalavras(empresa, achados) {
  const palavras = [
    ...new Set((empresa.palavras_chave ?? []).map((p) => p.trim())),
  ].filter(Boolean);

  if (palavras.length === 0) return 0;

  const encontradas = new Set([
    ...achados.noObjeto,
    ...achados.nosItens.map(({ palavra }) => palavra),
  ]);

  return Math.round((PESOS.palavras * encontradas.size) / palavras.length);
}

function pontosDeLocalizacao(empresa, edital) {
  if (
    empresa.codigo_ibge &&
    edital.unidade_codigo_ibge === empresa.codigo_ibge
  ) {
    return PESOS.localizacao.municipio;
  }

  if (empresa.uf_sigla && edital.unidade_uf_sigla === empresa.uf_sigla) {
    return PESOS.localizacao.uf;
  }

  return 0;
}

// Edital sem prazo (credenciamento, por exemplo) não fecha: o prazo é
// viável.
function pontosDePrazo(diasAteFechar) {
  if (diasAteFechar === null) return PESOS.prazo.viavel;

  return diasAteFechar >= PESOS.prazo.diasViaveis
    ? PESOS.prazo.viavel
    : PESOS.prazo.curto;
}

// Calcula a nota do edital para a empresa. Devolve { nota, detalhamento },
// com os pontos de cada critério somando exatamente a nota, ou null para
// edital encerrado, que não recebe nota.
//
// Se nem o ramo nem as palavras-chave batem, o edital não tem a ver com a
// empresa: a nota é 0 em tudo, mesmo que o local e o prazo sirvam.
//
// `achados` (de palavrasNoEdital) pode vir pronto, para não procurar duas
// vezes.
function calcularEncaixe(
  empresa,
  edital,
  {
    agora = new Date(),
    achados = palavrasNoEdital(empresa.palavras_chave ?? [], edital),
  } = {},
) {
  const prazo = edital.data_encerramento_proposta;
  const diasAteFechar = prazo
    ? (new Date(prazo).getTime() - agora.getTime()) / UM_DIA_MS
    : null;

  if (diasAteFechar !== null && diasAteFechar < 0) return null;

  const ramo = pontosDeRamo(empresa, edital);
  const palavras = pontosDePalavras(empresa, achados);

  if (ramo === 0 && palavras === 0) {
    return {
      nota: 0,
      detalhamento: { ramo: 0, palavras: 0, localizacao: 0, prazo: 0 },
    };
  }

  const detalhamento = {
    ramo,
    palavras,
    localizacao: pontosDeLocalizacao(empresa, edital),
    prazo: pontosDePrazo(diasAteFechar),
  };

  const soma = Object.values(detalhamento).reduce((a, b) => a + b, 0);

  return { nota: soma, detalhamento };
}

// Os máximos de cada critério, para mostrar "Ramo 40/40".
function maximos() {
  return {
    ramo: PESOS.ramo,
    palavras: PESOS.palavras,
    localizacao: Math.max(PESOS.localizacao.municipio, PESOS.localizacao.uf),
    prazo: Math.max(PESOS.prazo.viavel, PESOS.prazo.curto),
  };
}

exports.palavrasNoEdital = palavrasNoEdital;
exports.calcularEncaixe = calcularEncaixe;
exports.maximos = maximos;
