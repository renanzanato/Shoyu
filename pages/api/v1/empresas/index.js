import empresa from "models/empresa.js";
import responderErroDeCnpj from "models/erros-de-cnpj.js";

// POST /api/v1/empresas  { "cnpj": "12.345.678/0001-90" }
//
// Valida o CNPJ, consulta a Receita, converte e salva a empresa. Responde
// 201 se ela é nova e 200 se já estava cadastrada (os dados públicos são
// atualizados, sem duplicar). Empresa que não está ativa é cadastrada, mas
// vem com um `aviso` de que não pode licitar.
async function empresas(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  try {
    const convertida = await empresa.consultar(request.body?.cnpj);
    const { empresa: salva, criada } = await empresa.salvar(convertida);

    return response.status(criada ? 201 : 200).json({
      empresa: empresa.paraResposta(salva),
      aviso: empresa.avisoDaSituacao(salva),
    });
  } catch (erro) {
    if (!responderErroDeCnpj(erro, response)) throw erro;
  }
}

export default empresas;
