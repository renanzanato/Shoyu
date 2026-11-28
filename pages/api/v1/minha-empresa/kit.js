import { zipSync } from "fflate";
import { cabecalhoDoDownload } from "infra/download.js";
import empresaDoUsuario from "models/empresa-do-usuario.js";
import kitDaEmpresa from "models/kit.js";
import sessao from "models/sessao.js";

// GET /api/v1/minha-empresa/kit
//
// Baixa um ZIP com os documentos da empresa de quem entrou, para mandar
// junto com a proposta: os PDFs enviados na aba Documentos e as certidões
// automáticas, o que estiver em dia (ver models/kit.js).

export const config = { api: { responseLimit: false }, maxDuration: 60 };

async function kit(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para baixar os documentos." });
  }

  let resultado;

  try {
    resultado = await kitDaEmpresa.montar(quem.id);
  } catch (erro) {
    if (erro instanceof empresaDoUsuario.ErroSemEmpresaAcompanhada) {
      return response
        .status(409)
        .json({ erro: "Escolha a sua empresa antes de baixar os documentos." });
    }

    throw erro;
  }

  if (resultado.arquivos.length === 0) {
    return response.status(404).json({
      erro: "Nenhum documento guardado ainda. Envie os PDFs na aba Documentos.",
    });
  }

  const zip = zipSync(
    Object.fromEntries(
      resultado.arquivos.map(({ nome, arquivo }) => [
        nome,
        new Uint8Array(arquivo),
      ]),
    ),
  );

  response.setHeader("Content-Type", "application/zip");
  response.setHeader(
    "Content-Disposition",
    cabecalhoDoDownload(`documentos-${resultado.empresa.cnpj}.zip`),
  );

  return response.status(200).send(Buffer.from(zip));
}

export default kit;
