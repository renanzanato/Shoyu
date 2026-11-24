import documentosDaEmpresa from "models/documentos-da-empresa.js";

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

// O corpo, ou null se passar do limite (para de ler na hora).
async function lerCorpo(request) {
  const pedacos = [];
  let tamanho = 0;

  for await (const pedaco of request) {
    tamanho += pedaco.length;

    if (tamanho > documentosDaEmpresa.TAMANHO_MAXIMO) return null;

    pedacos.push(Buffer.from(pedaco));
  }

  return Buffer.concat(pedacos);
}

async function receber(request, response, acesso) {
  const declarado = Number(request.headers?.["content-length"]);
  const arquivo =
    declarado > documentosDaEmpresa.TAMANHO_MAXIMO
      ? null
      : await lerCorpo(request);

  if (arquivo === null) {
    return response.status(413).json({ erro: "O arquivo pode ter até 5 MB." });
  }

  try {
    const item = await documentosDaEmpresa.enviar(
      acesso.usuarioId,
      acesso.empresaId,
      {
        tipo: request.query.tipo,
        arquivo,
        nome: request.query.nome,
        validade: request.query.validade,
      },
      { cnpj: acesso.cnpj },
    );

    return response.status(200).json(item);
  } catch (erro) {
    if (!(erro instanceof documentosDaEmpresa.ErroDocumentoInvalido)) {
      throw erro;
    }

    return response.status(erro.status).json({ erro: erro.message });
  }
}

async function entregar(request, response, acesso) {
  const encontrado = await documentosDaEmpresa.arquivo(
    acesso.usuarioId,
    acesso.empresaId,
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
    documentosDaEmpresa.cabecalhoDoDownload(encontrado.nomeArquivo),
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

  const acesso = await documentosDaEmpresa.acessoDaRequisicao(
    request,
    response,
  );

  if (!acesso) return;

  if (request.method === "PUT") return receber(request, response, acesso);

  return entregar(request, response, acesso);
}

export default documento;
