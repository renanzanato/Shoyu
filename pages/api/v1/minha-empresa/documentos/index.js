import documentosDaEmpresa from "models/documentos-da-empresa.js";

// GET /api/v1/minha-empresa/documentos
//
// Os documentos que quem entrou guarda para a empresa que acompanha:
// { documentos: [{ tipo, nome, temValidade, comoObter, enviado, situacao }],
//   resumo: { valida, vence_em_breve, vencida, faltando } }.
// A situação é a de agora, calculada a cada pedido.
async function documentos(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const acesso = await documentosDaEmpresa.acessoDaRequisicao(
    request,
    response,
  );

  if (!acesso) return;

  return response.status(200).json(
    await documentosDaEmpresa.listar(acesso.usuarioId, acesso.empresaId, {
      cnpj: acesso.cnpj,
    }),
  );
}

export default documentos;
