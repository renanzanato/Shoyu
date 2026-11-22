import empresa from "models/empresa.js";
import documentosDaEmpresa from "models/documentos-da-empresa.js";
import responderErroDeCnpj from "models/erros-de-cnpj.js";
import sessao from "models/sessao.js";
import usuario from "models/usuario.js";

// A empresa de quem entrou. Buscar editais por CNPJ é livre; guardar a
// empresa e as marcações exige login.
//
// GET    /api/v1/minha-empresa                 { empresa, aviso, marcados }
// PUT    /api/v1/minha-empresa  { "cnpj": ... } escolhe a empresa
// DELETE /api/v1/minha-empresa                 deixa de acompanhar
//
// `empresa` é null enquanto o usuário não escolheu. Trocar de empresa zera
// as marcações; escolher a mesma de novo mantém.

const METODOS = ["GET", "PUT", "DELETE"];

async function responderComAEmpresa(usuarioId, response) {
  const { empresa: escolhida, marcados } =
    await usuario.empresaDoUsuario(usuarioId);
  const enviados = escolhida
    ? await documentosDaEmpresa.marcacoes(usuarioId, escolhida.id)
    : {};

  return response.status(200).json({
    empresa: escolhida && empresa.paraResposta(escolhida),
    aviso: escolhida && empresa.avisoDaSituacao(escolhida),
    marcados: { ...marcados, ...enviados },
  });
}

// A empresa já cadastrada (a busca da página inicial cadastra) ou, se não
// estiver, consultada na Receita agora. Lança os erros da consulta.
async function cadastrada(cnpj) {
  const limpo = empresa.validarCnpj(cnpj);
  const existente = await empresa.buscarPorCnpj(limpo);

  if (existente) return existente;

  const { empresa: salva } = await empresa.salvar(
    await empresa.consultar(limpo),
  );

  return salva;
}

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
      const escolhida = await cadastrada(request.body?.cnpj);

      await usuario.escolherEmpresa(quem.id, escolhida.cnpj);
    } catch (erro) {
      if (!responderErroDeCnpj(erro, response)) throw erro;

      return;
    }
  }

  if (request.method === "DELETE") {
    await usuario.sairDaEmpresa(quem.id);
  }

  return responderComAEmpresa(quem.id, response);
}

export default minhaEmpresa;
