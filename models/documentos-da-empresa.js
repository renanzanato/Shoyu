const database = require("../infra/database.js");
const certidoes = require("./certidoes.js");
const sessao = require("./sessao.js");
const usuario = require("./usuario.js");
const lista = require("./lista-de-documentos.js");
const { calcularSituacao, resumir } = require("./situacao-do-documento.js");

// Os documentos que cada pessoa guarda para a empresa que acompanha (tabela
// documentos_empresa). O PDF fica no próprio Postgres; a situação é sempre
// calculada na hora, nunca salva.

const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const TAMANHO_MAXIMO_DO_NOME = 200;
const FORMATO_DE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const ASSINATURA_DO_PDF = Buffer.from("%PDF-");

class ErroDocumentoInvalido extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.name = "ErroDocumentoInvalido";
    this.status = status;
  }
}

function dataValida(texto) {
  if (typeof texto !== "string" || !FORMATO_DE_DATA.test(texto)) return false;

  const data = new Date(`${texto}T00:00:00Z`);

  return (
    !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === texto
  );
}

// Só o nome, sem a pasta (alguns navegadores mandam o caminho inteiro), sem
// caracteres de controle e sem aspas (vai no cabeçalho do download).
function limparNome(nome, tipo) {
  const limpo = String(nome ?? "")
    .split(/[\\/]/)
    .pop()
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .trim()
    .slice(0, TAMANHO_MAXIMO_DO_NOME);

  return limpo || `${tipo}.pdf`;
}

function ehPdf(arquivo) {
  return (
    arquivo.length >= ASSINATURA_DO_PDF.length &&
    arquivo.subarray(0, ASSINATURA_DO_PDF.length).equals(ASSINATURA_DO_PDF)
  );
}

// Confere o envio e devolve o que vai para o banco. Lança
// ErroDocumentoInvalido com o status HTTP da resposta.
function validarEnvio({ tipo, arquivo, nome, validade }) {
  const documento = lista.buscar(tipo);

  if (!documento) {
    throw new ErroDocumentoInvalido("Esse documento não está na lista.", 404);
  }

  if (!arquivo || arquivo.length === 0) {
    throw new ErroDocumentoInvalido("Escolha o arquivo PDF.");
  }

  if (arquivo.length > TAMANHO_MAXIMO) {
    throw new ErroDocumentoInvalido("O arquivo pode ter até 5 MB.", 413);
  }

  if (!ehPdf(arquivo)) {
    throw new ErroDocumentoInvalido("Envie o documento em PDF.", 415);
  }

  if (documento.temValidade && !dataValida(validade)) {
    throw new ErroDocumentoInvalido("Informe a validade do documento.");
  }

  return {
    tipo,
    arquivo,
    nomeArquivo: limparNome(nome, tipo),
    validade: documento.temValidade ? validade : null,
  };
}

function enviadoParaResposta(linha) {
  if (!linha) return null;

  return {
    nomeArquivo: linha.nome_arquivo,
    validade: linha.validade,
    enviadoEm: new Date(linha.enviado_em).toISOString(),
    tamanho: linha.tamanho,
  };
}

function item(documento, linha, hoje, certidao = null) {
  const consultada =
    certidao?.situacao === "regular"
      ? { validade: certidao.validade, comprovante: certidao.comprovante }
      : null;

  return {
    tipo: documento.tipo,
    nome: documento.nome,
    temValidade: documento.temValidade,
    comoObter: lista.linkComoObter(documento),
    enviado: enviadoParaResposta(linha),
    ...(consultada ? { consultada } : {}),
    situacao: calcularSituacao(consultada ?? linha, hoje),
  };
}

// As colunas para a lista: tudo menos o arquivo em si.
const COLUNAS = `
  tipo, nome_arquivo, validade::text AS validade, enviado_em,
  octet_length(arquivo) AS tamanho
`;

// { documentos, resumo }: a lista inteira, na ordem de
// models/lista-de-documentos.js, cada um com a situação de hoje.
async function listar(
  usuarioId,
  empresaId,
  { hoje = new Date(), cnpj = null } = {},
) {
  const resultado = await database.query({
    text: `
      SELECT ${COLUNAS} FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2;
    `,
    values: [usuarioId, empresaId],
  });
  const porTipo = new Map(resultado.rows.map((linha) => [linha.tipo, linha]));
  const automaticas = cnpj ? await certidoes.daEmpresa(cnpj, { hoje }) : {};

  const documentos = lista.DOCUMENTOS_DA_EMPRESA.map((documento) =>
    item(
      documento,
      porTipo.get(documento.tipo),
      hoje,
      automaticas[documento.tipo],
    ),
  );

  return {
    documentos,
    resumo: resumir(documentos.map(({ situacao }) => situacao)),
  };
}

// Os documentos enviados no formato usado pelo checklist dos editais.
// Um PDF guardado é um documento que a empresa tem; a validade continua
// sendo comparada com o prazo de cada proposta em models/documentos.js.
async function marcacoes(usuarioId, empresaId) {
  const resultado = await database.query({
    text: `
      SELECT tipo, validade::text AS validade FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2;
    `,
    values: [usuarioId, empresaId],
  });

  return Object.fromEntries(
    resultado.rows.map(({ tipo, validade }) => [tipo, { tem: true, validade }]),
  );
}

// Guarda o documento (substitui o anterior do mesmo tipo) e devolve o item
// como a lista mostra: com o cnpj, a certidão consultada pelo Shoyu conta
// junto, como em listar(). Lança ErroDocumentoInvalido.
async function enviar(
  usuarioId,
  empresaId,
  envio,
  { hoje = new Date(), cnpj = null } = {},
) {
  const valido = validarEnvio(envio);

  const resultado = await database.query({
    text: `
      INSERT INTO documentos_empresa
        (usuario_id, empresa_id, tipo, arquivo, nome_arquivo, validade)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT ON CONSTRAINT documentos_empresa_um_por_tipo DO UPDATE SET
        arquivo = EXCLUDED.arquivo,
        nome_arquivo = EXCLUDED.nome_arquivo,
        validade = EXCLUDED.validade,
        enviado_em = now()
      RETURNING ${COLUNAS};
    `,
    values: [
      usuarioId,
      empresaId,
      valido.tipo,
      valido.arquivo,
      valido.nomeArquivo,
      valido.validade,
    ],
  });

  const automaticas = cnpj ? await certidoes.daEmpresa(cnpj, { hoje }) : {};

  return item(
    lista.buscar(valido.tipo),
    resultado.rows[0],
    hoje,
    automaticas[valido.tipo],
  );
}

// { arquivo (Buffer), nomeArquivo } ou null.
async function arquivo(usuarioId, empresaId, tipo) {
  if (!lista.buscar(tipo)) return null;

  const resultado = await database.query({
    text: `
      SELECT arquivo, nome_arquivo FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2 AND tipo = $3;
    `,
    values: [usuarioId, empresaId, tipo],
  });
  const linha = resultado.rows[0];

  return linha
    ? { arquivo: linha.arquivo, nomeArquivo: linha.nome_arquivo }
    : null;
}

// O Content-Disposition do download: o nome em ASCII para os navegadores
// antigos e o nome inteiro em UTF-8 (RFC 6266).
function cabecalhoDoDownload(nomeArquivo) {
  const ascii = nomeArquivo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  const utf8 = encodeURIComponent(nomeArquivo).replace(
    /['()*!]/g,
    (caractere) => `%${caractere.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

// Quem pode mexer nos documentos: { usuarioId, empresaId }. Sem sessão ou
// sem empresa escolhida, já responde (401 ou 409) e devolve null.
async function acessoDaRequisicao(request, response) {
  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    response
      .status(401)
      .json({ erro: "Entre no Shoyu para guardar os documentos." });

    return null;
  }

  const { empresa } = await usuario.empresaDoUsuario(quem.id);

  if (!empresa) {
    response
      .status(409)
      .json({ erro: "Escolha a sua empresa antes de enviar os documentos." });

    return null;
  }

  return { usuarioId: quem.id, empresaId: empresa.id, cnpj: empresa.cnpj };
}

exports.TAMANHO_MAXIMO = TAMANHO_MAXIMO;
exports.ErroDocumentoInvalido = ErroDocumentoInvalido;
exports.validarEnvio = validarEnvio;
exports.listar = listar;
exports.marcacoes = marcacoes;
exports.enviar = enviar;
exports.arquivo = arquivo;
exports.acessoDaRequisicao = acessoDaRequisicao;
exports.cabecalhoDoDownload = cabecalhoDoDownload;
