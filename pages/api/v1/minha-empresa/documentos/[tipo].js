import empresaDoUsuario from "models/empresa-do-usuario.js";
import { TAMANHO_MAXIMO_DO_PDF } from "models/prontidao.js";
import sessao from "models/sessao.js";

// Um documento da empresa de quem entrou.
//
// PUT /api/v1/minha-empresa/documentos/<tipo>?validade=AAAA-MM-DD&nome=...
//   O corpo é o PDF cru (Content-Type: application/pdf), até 5 MB.
//   Substitui o anterior do mesmo tipo. Devolve o item da lista.
// GET /api/v1/minha-empresa/documentos/<tipo>
//   Baixa o PDF.
//
// Só quem enviou vê e baixa: certidões e balanços são dados sensíveis.

// O PDF chega cru, sem o limite de 1 MB do Next; o limite é o nosso.
export const config = { api: { bodyParser: false, responseLimit: false } };

const METODOS = ["GET", "PUT"];

const STATUS_DO_ERRO_DE_DOCUMENTO = {
  tipo_desconhecido: 404,
  arquivo_vazio: 400,
  arquivo_grande_demais: 413,
  nao_eh_pdf: 415,
  validade_invalida: 400,
};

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

// O corpo, ou null se passar do limite (para de ler na hora).
async function lerCorpo(request) {
  const pedacos = [];
  let tamanho = 0;

  for await (const pedaco of request) {
    tamanho += pedaco.length;

    if (tamanho > TAMANHO_MAXIMO_DO_PDF) return null;

    pedacos.push(Buffer.from(pedaco));
  }

  return Buffer.concat(pedacos);
}

async function receber(request, response, usuarioId) {
  const declarado = Number(request.headers?.["content-length"]);
  const arquivo =
    declarado > TAMANHO_MAXIMO_DO_PDF ? null : await lerCorpo(request);

  if (arquivo === null) {
    return response.status(413).json({ erro: "O arquivo pode ter até 5 MB." });
  }

  const item = await empresaDoUsuario.enviarDocumento(usuarioId, {
    tipo: request.query.tipo,
    arquivo,
    nome: request.query.nome,
    validade: request.query.validade,
  });

  return response.status(200).json(item);
}

async function entregar(request, response, usuarioId) {
  const encontrado = await empresaDoUsuario.buscarArquivo(
    usuarioId,
    request.query.tipo,
  );

  if (!encontrado) {
    return response
      .status(404)
      .json({ erro: "Esse documento ainda não foi enviado." });
  }

  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("Content-Type", "application/pdf");
  response.setHeader(
    "Content-Disposition",
    cabecalhoDoDownload(encontrado.nomeArquivo),
  );
  response.setHeader("X-Content-Type-Options", "nosniff");

  return response.status(200).send(encontrado.arquivo);
}

async function documento(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para guardar os documentos." });
  }

  try {
    if (request.method === "PUT") {
      return await receber(request, response, quem.id);
    }

    return await entregar(request, response, quem.id);
  } catch (erro) {
    if (erro instanceof empresaDoUsuario.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de enviar os documentos." });
    }

    if (erro instanceof empresaDoUsuario.ErroDocumentoInvalido) {
      const status = STATUS_DO_ERRO_DE_DOCUMENTO[erro.motivo] ?? 400;

      return response.status(status).json({ erro: erro.message });
    }

    throw erro;
  }
}

export default documento;
