const database = require("../infra/database.js");
const { prioridadeDoNome } = require("../infra/documento.js");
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

// Os arquivos do edital ({ titulo, url }), na ordem de
// TIPOS_DO_ARQUIVO_PRINCIPAL; no mesmo tipo, pelo nome (o edital antes do
// TR, e minuta, projeto e planilha por último: infra/documento.js) e, no
// mesmo nome, o mais recente; até `limite`. O nome conta porque há órgão
// que publica tudo com o mesmo tipo, e as minutas costumam vir por último.
async function candidatos(editalId, limite) {
  const resultado = await database.query({
    text: `
      SELECT
        titulo,
        url,
        array_position($2::int[], tipo_documento_id) AS posicao_do_tipo
      FROM arquivos
      WHERE edital_id = $1
      ORDER BY
        array_position($2::int[], tipo_documento_id) NULLS LAST,
        data_publicacao_pncp DESC NULLS LAST,
        sequencial_documento DESC;
    `,
    values: [editalId, TIPOS_DO_ARQUIVO_PRINCIPAL],
  });

  // sort é estável: no mesmo tipo e nome, fica a ordem do banco.
  return resultado.rows
    .map((linha, ordem) => ({ ...linha, ordem }))
    .sort(
      (a, b) =>
        (a.posicao_do_tipo ?? Infinity) - (b.posicao_do_tipo ?? Infinity) ||
        prioridadeDoNome(a.titulo ?? "") - prioridadeDoNome(b.titulo ?? "") ||
        a.ordem - b.ordem,
    )
    .slice(0, limite)
    .map(({ titulo, url }) => ({ titulo, url }));
}

// O arquivo principal: o primeiro dessa ordem. É o mesmo que a lista de
// editais mostra (models/filtro.js). null se não houver arquivo.
async function principal(editalId) {
  return (await candidatos(editalId, 1))[0] ?? null;
}

exports.TIPOS_DO_ARQUIVO_PRINCIPAL = TIPOS_DO_ARQUIVO_PRINCIPAL;
exports.principal = principal;
// Os `limite` primeiros arquivos, na ordem do principal: de onde ler as
// exigências quando o primeiro não serve (models/exigencias.js).
exports.candidatos = candidatos;
exports.converter = converter;
exports.substituirDoEdital = substituirDoEdital;
