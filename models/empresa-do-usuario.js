// A empresa acompanhada por um usuário autenticado no servidor: vínculo do
// CNPJ, marcações manuais do checklist e documentos PDF guardados em
// documentos_empresa. Sempre devolve as marcações efetivas unificando
// marcações manuais e PDFs enviados. Regras de domínio apenas: sem acesso a
// request/response nem códigos de status HTTP.
const database = require("../infra/database.js");
const certidoes = require("./certidoes.js");
const empresaModel = require("./empresa.js");
const perfisDoNavegador = require("./perfis-do-navegador.js");
const prontidao = require("./prontidao.js");

const TAMANHO_MAXIMO_DO_NOME = 200;
const ASSINATURA_DO_PDF = Buffer.from("%PDF-");

const COLUNAS_DE_DOCUMENTO = `
  tipo, nome_arquivo, validade::text AS validade, enviado_em,
  octet_length(arquivo) AS tamanho
`;

class ErroSemEmpresaAcompanhada extends Error {
  constructor(mensagem = "Escolha a sua empresa antes de continuar.") {
    super(mensagem);
    this.name = "ErroSemEmpresaAcompanhada";
  }
}

class ErroDocumentoInvalido extends Error {
  constructor(mensagem, motivo) {
    super(mensagem);
    this.name = "ErroDocumentoInvalido";
    this.motivo = motivo;
  }
}

// Só o nome, sem pasta (alguns navegadores mandam o caminho inteiro), sem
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

// Confere o envio de um PDF e devolve os campos prontos para persistência.
// Lança ErroDocumentoInvalido com um motivo de domínio (sem status HTTP).
function validarEnvio({ tipo, arquivo, nome, validade }) {
  const documento = prontidao.buscarDocumentoDaEmpresa(tipo);

  if (!documento) {
    throw new ErroDocumentoInvalido(
      "Esse documento não está na lista.",
      "tipo_desconhecido",
    );
  }

  if (!arquivo || arquivo.length === 0) {
    throw new ErroDocumentoInvalido("Escolha o arquivo PDF.", "arquivo_vazio");
  }

  if (arquivo.length > prontidao.TAMANHO_MAXIMO_DO_PDF) {
    throw new ErroDocumentoInvalido(
      "O arquivo pode ter até 5 MB.",
      "arquivo_grande_demais",
    );
  }

  if (!ehPdf(arquivo)) {
    throw new ErroDocumentoInvalido("Envie o documento em PDF.", "nao_eh_pdf");
  }

  if (documento.temValidade && !prontidao.dataValida(validade)) {
    throw new ErroDocumentoInvalido(
      "Informe a validade do documento.",
      "validade_invalida",
    );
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

async function buscarVinculo(usuarioId) {
  const resultado = await database.query({
    text: `
      SELECT usuarios.documentos_marcados, to_jsonb(empresas.*) AS empresa
      FROM usuarios LEFT JOIN empresas ON empresas.id = usuarios.empresa_id
      WHERE usuarios.id = $1;
    `,
    values: [usuarioId],
  });
  const linha = resultado.rows[0];

  if (!linha?.empresa) return { empresa: null, marcadosManuais: {} };

  return {
    empresa: linha.empresa,
    marcadosManuais: linha.documentos_marcados ?? {},
  };
}

async function exigirEmpresa(usuarioId) {
  const { empresa } = await buscarVinculo(usuarioId);

  if (!empresa) throw new ErroSemEmpresaAcompanhada();

  return empresa;
}

async function marcacoesDosPdfs(usuarioId, empresaId) {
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

async function cadastrada(cnpj) {
  const limpo = empresaModel.validarCnpj(cnpj);
  const existente = await empresaModel.buscarPorCnpj(limpo);

  if (existente) return existente;

  const { empresa: salva } = await empresaModel.salvar(
    await empresaModel.consultar(limpo),
  );

  return salva;
}

// Consulta a empresa acompanhada pelo usuário autenticado, sempre com o
// conjunto unificado de marcações manuais e PDFs enviados.
async function consultar(usuarioId) {
  const { empresa, marcadosManuais } = await buscarVinculo(usuarioId);

  if (!empresa) return { empresa: null, aviso: null, marcados: {} };

  const enviados = await marcacoesDosPdfs(usuarioId, empresa.id);

  return {
    empresa: empresaModel.paraResposta(empresa),
    aviso: empresaModel.avisoDaSituacao(empresa),
    marcados: prontidao.unirMarcados(marcadosManuais, enviados),
  };
}

// Confirma o acompanhamento da empresa do CNPJ (cadastrando via Receita se
// necessário). Trocar de empresa zera as marcações manuais; escolher a mesma
// mantém. Devolve sempre o estado unificado de marcações manuais e PDFs.
// O que o Shoyu fez e leu na plataforma em nome de uma empresa, e as
// Configurações da Empresa e o rascunho da Proposta (CPF do representante e
// conta, issues #53 e #57): sai quando o Usuário troca de empresa ou deixa
// de acompanhar.
const TABELAS_DA_EMPRESA = [
  "acoes_na_plataforma",
  "mensagens_na_sessao",
  "pendencias_na_sessao",
  "configuracoes_da_empresa",
  "rascunhos_da_proposta",
  // Os lances que o Shoyu leu na disputa (issue #93).
  "lances_na_disputa",
  "chaves_mcp",
  "codigos_oauth_mcp",
  "tokens_oauth_mcp",
];

async function confirmar(usuarioId, cnpj) {
  const escolhida = await cadastrada(cnpj);

  // A credencial do Compras.gov.br é da empresa que se deixa: some junto,
  // senão fica no cofre sem como apagar pelo painel (models/cofre.js).
  await database.query({
    text: `
      DELETE FROM credenciais
      USING empresas
      WHERE credenciais.usuario_id = $1
        AND empresas.cnpj = $2
        AND credenciais.empresa_id <> empresas.id;
    `,
    values: [usuarioId, escolhida.cnpj],
  });
  // E o histórico do Shoyu na plataforma dela (models/acoes-na-plataforma.js),
  // com o que ele leu na sessão pública (models/sessao-publica.js).
  for (const tabela of TABELAS_DA_EMPRESA) {
    await database.query({
      text: `
        DELETE FROM ${tabela}
        USING empresas
        WHERE ${tabela}.usuario_id = $1
          AND empresas.cnpj = $2
          AND ${tabela}.empresa_id <> empresas.id;
      `,
      values: [usuarioId, escolhida.cnpj],
    });
  }
  // E a Sessão na plataforma dela (models/perfis-do-navegador.js).
  await perfisDoNavegador.revogarJa(usuarioId, {
    excetoEmpresaId: escolhida.id,
  });
  await database.query({
    text: `
      UPDATE usuarios
      SET
        documentos_marcados = CASE
          WHEN usuarios.empresa_id IS DISTINCT FROM empresas.id THEN '{}'::jsonb
          ELSE usuarios.documentos_marcados
        END,
        empresa_id = empresas.id,
        atualizado_em = now()
      FROM empresas
      WHERE usuarios.id = $1 AND empresas.cnpj = $2;
    `,
    values: [usuarioId, escolhida.cnpj],
  });

  return consultar(usuarioId);
}

// Deixa de acompanhar a empresa atual e limpa as marcações manuais.
async function sair(usuarioId) {
  // E a credencial do Compras.gov.br dela, com a Sessão na plataforma
  // (models/cofre.js) e o histórico (models/acoes-na-plataforma.js).
  await database.query({
    text: "DELETE FROM credenciais WHERE usuario_id = $1;",
    values: [usuarioId],
  });
  await perfisDoNavegador.revogarJa(usuarioId);
  for (const tabela of TABELAS_DA_EMPRESA) {
    await database.query({
      text: `DELETE FROM ${tabela} WHERE usuario_id = $1;`,
      values: [usuarioId],
    });
  }
  await database.query({
    text: `
      UPDATE usuarios
      SET empresa_id = NULL, documentos_marcados = '{}'::jsonb, atualizado_em = now()
      WHERE id = $1;
    `,
    values: [usuarioId],
  });

  return { empresa: null, aviso: null, marcados: {} };
}

// Substitui as marcações manuais da empresa acompanhada e devolve o conjunto
// efetivo unificado com eventuais PDFs já enviados. Lança
// ErroMarcadosInvalidos ou ErroSemEmpresaAcompanhada.
async function guardarMarcados(usuarioId, marcados) {
  prontidao.validarMarcados(marcados);

  const resultado = await database.query({
    text: `
      UPDATE usuarios
      SET documentos_marcados = $2::jsonb, atualizado_em = now()
      WHERE id = $1 AND empresa_id IS NOT NULL
      RETURNING empresa_id, documentos_marcados;
    `,
    values: [usuarioId, JSON.stringify(marcados)],
  });

  const linha = resultado.rows[0];
  if (!linha) throw new ErroSemEmpresaAcompanhada();

  const enviados = await marcacoesDosPdfs(usuarioId, linha.empresa_id);

  return prontidao.unirMarcados(linha.documentos_marcados, enviados);
}

// { documentos, resumo } na ordem do catálogo único, com a situação de hoje.
// Lança ErroSemEmpresaAcompanhada se o usuário ainda não escolheu empresa.
async function listarDocumentos(usuarioId, { hoje = new Date() } = {}) {
  const empresa = await exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT ${COLUNAS_DE_DOCUMENTO} FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2;
    `,
    values: [usuarioId, empresa.id],
  });

  const enviadosPorTipo = new Map(
    resultado.rows.map((linha) => [linha.tipo, enviadoParaResposta(linha)]),
  );
  const automaticas = await certidoes.daEmpresa(empresa.cnpj, { hoje });

  return prontidao.montarListaDaEmpresa({
    enviadosPorTipo,
    certidoes: automaticas,
    hoje,
  });
}

// Guarda (ou substitui) o PDF de um documento da empresa acompanhada e
// devolve o item montado com a situação recalculada. Lança
// ErroSemEmpresaAcompanhada ou ErroDocumentoInvalido.
async function enviarDocumento(usuarioId, envio, { hoje = new Date() } = {}) {
  const valido = validarEnvio(envio);
  const empresa = await exigirEmpresa(usuarioId);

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
      RETURNING ${COLUNAS_DE_DOCUMENTO};
    `,
    values: [
      usuarioId,
      empresa.id,
      valido.tipo,
      valido.arquivo,
      valido.nomeArquivo,
      valido.validade,
    ],
  });

  const automaticas = await certidoes.daEmpresa(empresa.cnpj, { hoje });

  return prontidao.montarDocumentoDaEmpresa(
    prontidao.buscarDocumentoDaEmpresa(valido.tipo),
    {
      enviado: enviadoParaResposta(resultado.rows[0]),
      certidao: automaticas[valido.tipo] ?? null,
      hoje,
    },
  );
}

// { arquivo (Buffer), nomeArquivo } do PDF guardado, ou null se não enviado.
// Lança ErroSemEmpresaAcompanhada se o usuário ainda não escolheu empresa.
async function buscarArquivo(usuarioId, tipo) {
  const empresa = await exigirEmpresa(usuarioId);

  if (!prontidao.buscarDocumentoDaEmpresa(tipo)) return null;

  const resultado = await database.query({
    text: `
      SELECT arquivo, nome_arquivo FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2 AND tipo = $3;
    `,
    values: [usuarioId, empresa.id, tipo],
  });
  const linha = resultado.rows[0];

  return linha
    ? { arquivo: linha.arquivo, nomeArquivo: linha.nome_arquivo }
    : null;
}

exports.ErroSemEmpresaAcompanhada = ErroSemEmpresaAcompanhada;
exports.ErroDocumentoInvalido = ErroDocumentoInvalido;
exports.ErroMarcadosInvalidos = prontidao.ErroMarcadosInvalidos;
exports.exigirEmpresa = exigirEmpresa;
exports.consultar = consultar;
exports.confirmar = confirmar;
exports.sair = sair;
exports.guardarMarcados = guardarMarcados;
exports.listarDocumentos = listarDocumentos;
exports.enviarDocumento = enviarDocumento;
exports.buscarArquivo = buscarArquivo;
