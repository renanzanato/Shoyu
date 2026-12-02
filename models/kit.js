// O kit da empresa: os PDFs para mandar junto com a proposta, num ZIP
// (GET /api/v1/minha-empresa/kit). Para cada documento da lista da empresa,
// vale o que está em dia: o PDF enviado na aba Documentos ou o comprovante
// da certidão automática (enquanto a Infosimples guarda, 7 dias). Sem
// nenhum em dia, vai o que houver, marcado "(vencido)" no nome.
const database = require("../infra/database.js");
const documento = require("../infra/documento.js");
const certidoes = require("./certidoes.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const prontidao = require("./prontidao.js");

// O comprovante, ou null se não deu para baixar.
async function baixarComprovante(url) {
  try {
    return Buffer.from(await documento.baixar(url));
  } catch (erro) {
    if (erro instanceof documento.ErroDocumentoIlegivel) return null;
    throw erro;
  }
}

// "01 - Certidão federal (Receita Federal e PGFN).pdf".
function nomeNoKit(ordem, { nome }, vencido) {
  const limpo = nome.replace(/[\\/:*?"<>|]/g, "-");

  return `${String(ordem).padStart(2, "0")} - ${limpo}${vencido ? " (vencido)" : ""}.pdf`;
}

function emDia(validade, dia) {
  return validade === null || validade >= dia;
}

// O arquivo do documento e se está vencido, ou null se não há nenhum.
async function arquivoDoDocumento(tipo, { enviados, automaticas, dia }) {
  const enviado = enviados.get(tipo) ?? null;
  const certidao = automaticas[tipo];
  const certidaoEmDia =
    certidao?.situacao === "regular" &&
    certidao.comprovante &&
    certidao.validade !== null &&
    certidao.validade >= dia;

  if (enviado && emDia(enviado.validade, dia)) {
    return { arquivo: enviado.arquivo, vencido: false };
  }

  if (certidaoEmDia) {
    const arquivo = await baixarComprovante(certidao.comprovante);

    if (arquivo) return { arquivo, vencido: false };
  }

  return enviado ? { arquivo: enviado.arquivo, vencido: true } : null;
}

// Os PDFs enviados e as certidões automáticas da empresa, para escolher o
// arquivo de cada documento.
async function contextoDaEmpresa(usuarioId, empresa, hoje) {
  const resultado = await database.query({
    text: `
      SELECT tipo, arquivo, validade::text AS validade FROM documentos_empresa
      WHERE usuario_id = $1 AND empresa_id = $2;
    `,
    values: [usuarioId, empresa.id],
  });

  return {
    enviados: new Map(resultado.rows.map((linha) => [linha.tipo, linha])),
    automaticas: await certidoes.daEmpresa(empresa.cnpj, { hoje }),
    dia: prontidao.dataEmBrasilia(hoje),
  };
}

// Os documentos da empresa que estão em dia, para anexar numa convocação
// (models/sessao-publica.js): Map tipo -> { nome (do arquivo), arquivo }.
// Vencido não entra: anexar documento vencido inabilita.
async function emDiaParaAnexar(usuarioId, empresa, { hoje = new Date() } = {}) {
  const contexto = await contextoDaEmpresa(usuarioId, empresa, hoje);
  const emDiaPorTipo = new Map();

  for (const doc of prontidao.DOCUMENTOS_DA_EMPRESA) {
    const achado = await arquivoDoDocumento(doc.tipo, contexto);

    if (achado && !achado.vencido) {
      emDiaPorTipo.set(doc.tipo, {
        nome: nomeNoKit(emDiaPorTipo.size + 1, doc, false),
        arquivo: achado.arquivo,
      });
    }
  }

  return emDiaPorTipo;
}

// { empresa, arquivos: [{ nome, arquivo (Buffer) }] } na ordem da lista da
// empresa. Lança ErroSemEmpresaAcompanhada.
async function montar(usuarioId, { hoje = new Date() } = {}) {
  const { empresa } = await empresaDoUsuario.consultar(usuarioId);

  if (!empresa) throw new empresaDoUsuario.ErroSemEmpresaAcompanhada();

  const contexto = await contextoDaEmpresa(usuarioId, empresa, hoje);
  const arquivos = [];

  for (const doc of prontidao.DOCUMENTOS_DA_EMPRESA) {
    const achado = await arquivoDoDocumento(doc.tipo, contexto);

    if (achado) {
      arquivos.push({
        nome: nomeNoKit(arquivos.length + 1, doc, achado.vencido),
        arquivo: achado.arquivo,
      });
    }
  }

  return { empresa, arquivos };
}

exports.montar = montar;
exports.emDiaParaAnexar = emDiaParaAnexar;
