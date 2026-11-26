import empresaDoUsuario from "models/empresa-do-usuario.js";
import responderErroDeCnpj from "models/erros-de-cnpj.js";
import sessao from "models/sessao.js";

// A empresa de quem entrou. Buscar editais por CNPJ é livre; guardar a
// empresa e as marcações exige login.
//
// GET    /api/v1/minha-empresa                 { empresa, aviso, marcados }
// PUT    /api/v1/minha-empresa  { "cnpj": ... } escolhe a empresa
// DELETE /api/v1/minha-empresa                 deixa de acompanhar
//
// `empresa` é null enquanto o usuário não escolheu. Trocar de empresa zera
// as marcações manuais; escolher a mesma de novo mantém. Em todos os casos,
// `marcados` traz o conjunto unificado de marcações manuais e PDFs enviados.

const METODOS = ["GET", "PUT", "DELETE"];

async function minhaEmpresa(request, response) {
  response.setHeader("Cache-Control", "no-store");

  if (!METODOS.includes(request.method)) {
    response.setHeader("Allow", METODOS.join(", "));

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const quem = await sessao.usuarioDaRequisicao(request);

  if (!quem) {
    return response
      .status(401)
      .json({ erro: "Entre no Shoyu para guardar a sua empresa." });
  }

  if (request.method === "PUT") {
    try {
      const resultado = await empresaDoUsuario.confirmar(
        quem.id,
        request.body?.cnpj,
      );

      return response.status(200).json(resultado);
    } catch (erro) {
      if (!responderErroDeCnpj(erro, response)) throw erro;

      return;
    }
  }

  if (request.method === "DELETE") {
    return response.status(200).json(await empresaDoUsuario.sair(quem.id));
  }

  return response.status(200).json(await empresaDoUsuario.consultar(quem.id));
}

export default minhaEmpresa;
