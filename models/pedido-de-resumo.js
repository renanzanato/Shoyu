// O pedido à IA e a validação da resposta. models/resumo.js consome daqui
// ao gerar e ao resumir os editais da página.
const ITENS_NA_ENTRADA = 30;

const TAMANHO_MAXIMO_DO_QUE_COMPRA = 200;
const TAMANHO_MAXIMO_DA_QUANTIDADE = 120;
const FRASES_NO_MAXIMO = 3;

const INSTRUCOES = `Você resume editais de licitação para pequenas empresas.
Recebe um edital em JSON (objeto, órgão, local e itens) e responde em JSON:
- o_que_compra: o que o órgão está comprando ou contratando, em português simples, em uma ou duas frases curtas, com no máximo ${TAMANHO_MAXIMO_DO_QUE_COMPRA} caracteres. Diga só o essencial: deixe de fora a modalidade ("registro de preços", "credenciamento"), o nome do órgão, o local e a lista de todos os itens.
- quantidade_principal: a quantidade do item principal com a unidade (por exemplo "1000 caixas de luva M"), com no máximo ${TAMANHO_MAXIMO_DA_QUANTIDADE} caracteres, ou null se não estiver clara.
Regras:
- No máximo ${FRASES_NO_MAXIMO} frases somando os dois campos.
- Use só o que está no edital. Não invente nada.
- Não escreva valor em reais nem datas.
- Todo número que você escrever precisa aparecer no edital. Na dúvida, não escreva o número.`;

const ESQUEMA = {
  type: "object",
  properties: {
    o_que_compra: {
      type: "string",
      description: "O que o edital compra, em uma ou duas frases curtas.",
    },
    quantidade_principal: {
      anyOf: [{ type: "string" }, { type: "null" }],
      description: "Quantidade do item principal com a unidade, ou null.",
    },
  },
  required: ["o_que_compra", "quantidade_principal"],
  additionalProperties: false,
};

function local(municipio, uf) {
  return [municipio, uf].filter(Boolean).join("/") || null;
}

function numeroOuNull(valor) {
  return valor === null || valor === undefined ? null : Number(valor);
}

// O que vai para a IA: só dados públicos do edital. Valor e prazo ficam de
// fora (vêm do banco), e nada da empresa ou do usuário vai junto.
function entradaDoEdital(edital, itens) {
  return {
    objeto: edital.objeto_compra,
    orgao: edital.orgao_razao_social,
    local: local(edital.unidade_municipio_nome, edital.unidade_uf_sigla),
    itens: itens.slice(0, ITENS_NA_ENTRADA).map((item) => ({
      numero: item.numero_item,
      descricao: item.descricao,
      quantidade: numeroOuNull(item.quantidade),
      unidade: item.unidade_medida ?? null,
    })),
  };
}

// Os números de um texto, com o ponto de milhar tirado ("1.000" -> "1000").
function numeros(texto) {
  return new Set(
    String(texto)
      .replace(/(\d)\.(?=\d{3})/g, "$1")
      .match(/\d+/g),
  );
}

function contarFrases(texto) {
  return texto.split(/[.!?]+(?:\s|$)/).filter((frase) => frase.trim() !== "")
    .length;
}

// Os campos da resposta, limpos, ou null se ela não tem o formato.
function camposDaResposta(dados) {
  if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
    return null;
  }

  const { o_que_compra, quantidade_principal } = dados;

  if (typeof o_que_compra !== "string") return null;
  if (
    quantidade_principal !== null &&
    typeof quantidade_principal !== "string"
  ) {
    return null;
  }

  return {
    o_que_compra: o_que_compra.trim(),
    quantidade_principal: quantidade_principal?.trim() || null,
  };
}

// Por que a resposta da IA foi recusada, em uma frase que dá para mandar de
// volta para ela, ou null se a resposta está boa. Recusa a resposta fora do
// formato, longa demais, com mais de 3 frases ou com número que não está no
// edital (inventado).
function motivoDaRecusa(dados, entrada) {
  const campos = camposDaResposta(dados);

  if (campos === null) {
    return "A resposta não veio no formato pedido: o_que_compra (texto) e quantidade_principal (texto ou null).";
  }

  const { o_que_compra: oQueCompra, quantidade_principal: quantidade } = campos;

  if (oQueCompra === "") return "o_que_compra veio vazio.";

  if (oQueCompra.length > TAMANHO_MAXIMO_DO_QUE_COMPRA) {
    return `o_que_compra tem ${oQueCompra.length} caracteres; o máximo é ${TAMANHO_MAXIMO_DO_QUE_COMPRA}. Escreva mais curto, só o essencial.`;
  }

  if (quantidade && quantidade.length > TAMANHO_MAXIMO_DA_QUANTIDADE) {
    return `quantidade_principal tem ${quantidade.length} caracteres; o máximo é ${TAMANHO_MAXIMO_DA_QUANTIDADE}.`;
  }

  const frases = contarFrases(oQueCompra) + contarFrases(quantidade ?? "");

  if (frases > FRASES_NO_MAXIMO) {
    return `A resposta tem ${frases} frases; o máximo é ${FRASES_NO_MAXIMO}.`;
  }

  const doEdital = numeros(JSON.stringify(entrada));
  const texto = [oQueCompra, quantidade].filter(Boolean).join(" ");

  for (const numero of numeros(texto)) {
    if (!doEdital.has(numero)) {
      return `O número ${numero} não aparece no edital. Use só números do edital.`;
    }
  }

  return null;
}

// Confere a resposta da IA. Devolve { o_que_compra, quantidade_principal }
// ou null quando ela é recusada (ver motivoDaRecusa).
function validarResposta(dados, entrada) {
  if (motivoDaRecusa(dados, entrada) !== null) return null;

  return camposDaResposta(dados);
}

// O resumo guardado: o texto da IA mais valor, prazo e local do banco.
function montarResumo(validada, edital) {
  const prazo = edital.data_encerramento_proposta;

  return {
    o_que_compra: validada.o_que_compra,
    quantidade_principal: validada.quantidade_principal,
    valor: numeroOuNull(edital.valor_total_estimado),
    prazo: prazo ? new Date(prazo).toISOString() : null,
    onde: local(edital.unidade_municipio_nome, edital.unidade_uf_sigla),
  };
}

// Hash (sha256) do objeto e dos itens que vão para a IA, calculado no banco
// para o edital `editais`. Se o edital mudar, o hash muda.
module.exports = {
  ESQUEMA,
  INSTRUCOES,
  ITENS_NA_ENTRADA,
  entradaDoEdital,
  montarResumo,
  motivoDaRecusa,
  validarResposta,
};
