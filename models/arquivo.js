const database = require("../infra/database.js");
const detalhe = require("./detalhe.js");
const edital = require("./edital.js");

// Campos do arquivo do PNCP que usamos (ver docs/pncp-itens-e-arquivos.md).
const CAMPOS = [
  "sequencialDocumento",
  "titulo",
  "tipoDocumentoId",
  "tipoDocumentoNome",
  "url",
  "dataPublicacaoPncp",
];

// Tipos de documento do PNCP, na ordem em que servem de arquivo principal:
// Edital, Aviso de Contratação Direta (dispensa) e Termo de Referência.
// Os outros tipos vêm depois.
const TIPOS_DO_ARQUIVO_PRINCIPAL = [2, 1, 4];

// Tipo de cada coluna da tabela arquivos que vem do converter.
const TIPOS_DAS_COLUNAS = {
  sequencial_documento: "integer",
  titulo: "text",
  tipo_documento_id: "integer",
  tipo_documento_nome: "text",
  url: "text",
  data_publicacao_pncp: "timestamptz",
};

// O PNCP às vezes manda o título com aspas dentro do texto: "\"edital.pdf\"".
function tirarAspas(titulo) {
  if (typeof titulo !== "string") return titulo;

  return titulo.replace(/^"(.*)"$/, "$1");
}

// Converte um arquivo cru do PNCP. Todo campo sempre existe no resultado: o
// que o PNCP não mandar vira null.
function converter(arquivoPncp) {
  const arquivo = {};

  for (const campo of CAMPOS) {
    arquivo[campo] = arquivoPncp[campo] ?? null;
  }

  arquivo.titulo = tirarAspas(arquivo.titulo);
  arquivo.dataPublicacaoPncp = edital.colocarFusoDeBrasilia(
    arquivo.dataPublicacaoPncp,
  );

  return arquivo;
}

// Deixa os arquivos do edital iguais à lista que o PNCP mandou. Devolve
// quantos arquivos ficaram salvos.
function substituirDoEdital(numeroControlePncp, arquivosPncp) {
  return detalhe.substituirDoEdital({
    tabela: "arquivos",
    chave: "sequencial_documento",
    tipos: TIPOS_DAS_COLUNAS,
    numeroControlePncp,
    registros: arquivosPncp.map((bruto) => ({
      convertido: converter(bruto),
      bruto,
    })),
  });
}

// O arquivo principal do edital ({ titulo, url }), na ordem de
// TIPOS_DO_ARQUIVO_PRINCIPAL e, no mesmo tipo, o mais recente. É o mesmo que
// a lista de editais mostra (models/filtro.js). null se não houver arquivo.
async function principal(editalId) {
  const resultado = await database.query({
    text: `
      SELECT titulo, url
      FROM arquivos
      WHERE edital_id = $1
      ORDER BY
        array_position($2::int[], tipo_documento_id) NULLS LAST,
        data_publicacao_pncp DESC NULLS LAST,
        sequencial_documento DESC
      LIMIT 1;
    `,
    values: [editalId, TIPOS_DO_ARQUIVO_PRINCIPAL],
  });

  return resultado.rows[0] ?? null;
}

exports.TIPOS_DO_ARQUIVO_PRINCIPAL = TIPOS_DO_ARQUIVO_PRINCIPAL;
exports.principal = principal;
exports.converter = converter;
exports.substituirDoEdital = substituirDoEdital;
