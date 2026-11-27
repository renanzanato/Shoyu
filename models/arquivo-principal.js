// Regra canônica de classificação e desempate do arquivo principal (issue #32).
//
// Única fonte das prioridades por tipo de documento do PNCP, prioridade do
// título (incluindo identificação de anexos secundários como minutas, projetos
// e planilhas), data de publicação e ordem sequencial. Consumida em SQL pela
// busca pública, por Oportunidades e pela fila de candidatos da leitura de
// exigências, e em JavaScript pelo detalhe do edital e pela escolha de PDF
// dentro de arquivos ZIP. Função pura (sem infra/).

// Tipos de documento do PNCP na ordem em que servem de arquivo principal:
// Edital (2), Aviso de Contratação Direta (1) e Termo de Referência (4).
// Os demais tipos vêm depois, empatados entre si.
const TIPOS_DO_ARQUIVO_PRINCIPAL = [2, 1, 4];

// Padrões aplicados ao nome do arquivo (sem pasta, sem acentos, minúsculas).
// Usados diretamente tanto em JS quanto na expressão SQL POSIX (~).
const PADRAO_ANEXO_SECUNDARIO =
  /minuta|projeto|planilha|modelo|prancha|orcamento|memorial/;
const PADRAO_EDITAL = /edital/;
const PADRAO_TERMO_OU_AVISO =
  /termo[ ._-]+de[ ._-]+referencia|(^|[^a-z0-9])tr([^a-z0-9]|$)|aviso/;

function tituloDe(arquivoOuTitulo) {
  if (typeof arquivoOuTitulo === "string") return arquivoOuTitulo;

  return arquivoOuTitulo?.titulo ?? "";
}

function nomeNormalizado(caminho) {
  return String(caminho ?? "")
    .split("/")
    .pop()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function prioridadeDoTitulo(caminho) {
  const nome = nomeNormalizado(caminho);

  if (PADRAO_ANEXO_SECUNDARIO.test(nome)) return 3;
  if (PADRAO_EDITAL.test(nome)) return 0;
  if (PADRAO_TERMO_OU_AVISO.test(nome)) return 1;

  return 2;
}

function prioridadeDoTipo(tipoDocumentoId) {
  const indice = TIPOS_DO_ARQUIVO_PRINCIPAL.indexOf(tipoDocumentoId);

  return indice === -1 ? TIPOS_DO_ARQUIVO_PRINCIPAL.length : indice;
}

function tempoDePublicacao(data) {
  if (!data) return -Infinity;

  const ms = new Date(data).getTime();

  return Number.isNaN(ms) ? -Infinity : ms;
}

function compararDatasDesc(dataA, dataB) {
  const tempoA = tempoDePublicacao(dataA);
  const tempoB = tempoDePublicacao(dataB);

  if (tempoA === tempoB) return 0;

  return tempoB > tempoA ? 1 : -1;
}

function compararSequencialDesc(seqA, seqB) {
  const a = seqA ?? -Infinity;
  const b = seqB ?? -Infinity;

  if (a === b) return 0;

  return b > a ? 1 : -1;
}

function compararTitulos(caminhoA, caminhoB) {
  return prioridadeDoTitulo(caminhoA) - prioridadeDoTitulo(caminhoB);
}

function compararArquivos(a, b) {
  return (
    prioridadeDoTipo(a.tipo_documento_id) -
      prioridadeDoTipo(b.tipo_documento_id) ||
    compararTitulos(a.titulo, b.titulo) ||
    compararDatasDesc(a.data_publicacao_pncp, b.data_publicacao_pncp) ||
    compararSequencialDesc(a.sequencial_documento, b.sequencial_documento)
  );
}

// Indica se o arquivo (ou título) é um anexo secundário — minuta, projeto,
// planilha, modelo, prancha, orçamento ou memorial — que não costuma trazer
// a lista principal de habilitação.
function ehAnexoSecundario(arquivoOuTitulo) {
  return PADRAO_ANEXO_SECUNDARIO.test(
    nomeNormalizado(tituloDe(arquivoOuTitulo)),
  );
}

// Escolhe o arquivo principal entre os anexos do edital sem alterar a lista
// recebida, devolvendo { titulo, tipo_documento_nome, url } ou null.
function escolher(arquivos) {
  if (!Array.isArray(arquivos) || arquivos.length === 0) return null;

  let melhor = arquivos[0];

  for (let indice = 1; indice < arquivos.length; indice += 1) {
    if (compararArquivos(arquivos[indice], melhor) < 0) {
      melhor = arquivos[indice];
    }
  }

  return {
    titulo: melhor.titulo ?? null,
    tipo_documento_nome: melhor.tipo_documento_nome ?? null,
    url: melhor.url ?? null,
  };
}

// Cláusula SQL de ordenação derivada das mesmas regras de compararArquivos:
// 1) tipo de documento (Edital, Aviso de Contratação Direta, TR, demais),
// 2) prioridade do título (sem pasta, sem acentos, case-insensitive),
// 3) data de publicação mais recente (nulos por último),
// 4) maior sequencial_documento (nulos por último).
function ordenacaoSql(tabela = "arquivos") {
  const tipos = TIPOS_DO_ARQUIVO_PRINCIPAL.join(", ");
  const foraDosTipos = TIPOS_DO_ARQUIVO_PRINCIPAL.length + 1;
  const nome = `lower(unaccent(split_part(coalesce(${tabela}.titulo, ''), '/', -1)))`;

  return `
    coalesce(
      array_position(ARRAY[${tipos}]::int[], ${tabela}.tipo_documento_id),
      ${foraDosTipos}
    ),
    CASE
      WHEN ${nome} ~ '${PADRAO_ANEXO_SECUNDARIO.source}' THEN 3
      WHEN ${nome} ~ '${PADRAO_EDITAL.source}' THEN 0
      WHEN ${nome} ~ '${PADRAO_TERMO_OU_AVISO.source}' THEN 1
      ELSE 2
    END,
    ${tabela}.data_publicacao_pncp DESC NULLS LAST,
    ${tabela}.sequencial_documento DESC NULLS LAST
  `;
}

exports.ehAnexoSecundario = ehAnexoSecundario;
exports.compararTitulos = compararTitulos;
exports.escolher = escolher;
exports.ordenacaoSql = ordenacaoSql;
