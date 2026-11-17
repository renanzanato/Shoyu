const detalhe = require("./detalhe.js");

// Campos do item do PNCP que usamos. A lista completa e o quanto cada um vem
// preenchido estão em docs/pncp-itens-e-arquivos.md.
const CAMPOS = [
  "numeroItem",
  "descricao",
  "quantidade",
  "valorUnitarioEstimado",
  "valorTotal",
  "unidadeMedida",
  "materialOuServico",
  "orcamentoSigiloso",
  "tipoBeneficio",
  "tipoBeneficioNome",
  "catalogoCodigoItem",
  "ncmNbsCodigo",
];

const CAMPOS_DE_VALOR = ["valorUnitarioEstimado", "valorTotal"];

// Tipo de cada coluna da tabela itens que vem do converter.
const TIPOS_DAS_COLUNAS = {
  numero_item: "integer",
  descricao: "text",
  quantidade: "numeric",
  valor_unitario_estimado: "numeric",
  valor_total: "numeric",
  unidade_medida: "text",
  material_ou_servico: "text",
  orcamento_sigiloso: "boolean",
  tipo_beneficio: "integer",
  tipo_beneficio_nome: "text",
  catalogo_codigo_item: "text",
  ncm_nbs_codigo: "text",
};

// Converte um item cru do PNCP. Todo campo sempre existe no resultado: o que
// o PNCP não mandar vira null.
function converter(itemPncp) {
  const item = {};

  for (const campo of CAMPOS) {
    item[campo] = itemPncp[campo] ?? null;
  }

  // O PNCP manda 0 quando o valor é sigiloso ou não foi informado, como no
  // edital.
  for (const campo of CAMPOS_DE_VALOR) {
    if (item[campo] === 0) item[campo] = null;
  }

  return item;
}

// Deixa os itens do edital iguais à lista que o PNCP mandou. Devolve quantos
// itens ficaram salvos.
function substituirDoEdital(numeroControlePncp, itensPncp) {
  return detalhe.substituirDoEdital({
    tabela: "itens",
    chave: "numero_item",
    tipos: TIPOS_DAS_COLUNAS,
    numeroControlePncp,
    registros: itensPncp.map((bruto) => ({
      convertido: converter(bruto),
      bruto,
    })),
  });
}

exports.converter = converter;
exports.substituirDoEdital = substituirDoEdital;
