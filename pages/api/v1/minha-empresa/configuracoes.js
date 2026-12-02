import configuracoesDaEmpresa from "models/configuracoes-da-empresa.js";
import sessao from "models/sessao.js";

// As Configurações da Empresa (issue #53): endereço, representante legal e
// dados bancários, que a página de proposta já abre preenchidos.
//
// GET /api/v1/minha-empresa/configuracoes
//   { configuracoes: null | {
//       endereco: { logradouro, numero, complemento, bairro, cep },
//       representante: { nome, cpf },
//       banco: { banco, agencia, conta } } }
// PUT /api/v1/minha-empresa/configuracoes  (o mesmo formato)
//   Guarda tudo de uma vez; o que não vem fica em branco. CEP e CPF voltam
//   só com os números. 400 com o motivo se algo preenchido não confere.
//
// São de quem guardou, para a empresa que ele acompanha: 409 sem empresa.
// Saem quando ele troca de empresa ou deixa de acompanhar.

const METODOS = ["GET", "PUT"];

async function rotaDasConfiguracoes(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para cuidar das configurações." });
  }

  try {
    const configuracoes =
      request.method === "PUT"
        ? await configuracoesDaEmpresa.guardar(quem.id, request.body ?? {})
        : await configuracoesDaEmpresa.consultar(quem.id);

    return response.status(200).json({ configuracoes });
  } catch (erro) {
    if (erro instanceof configuracoesDaEmpresa.ErroSemEmpresaAcompanhada) {
      return response.status(409).json({
        erro: "Escolha a sua empresa antes de cuidar das configurações.",
      });
    }

    if (erro instanceof configuracoesDaEmpresa.ErroNasConfiguracoes) {
      return response.status(400).json({ erro: erro.message });
    }

    throw erro;
  }
}

export default rotaDasConfiguracoes;
