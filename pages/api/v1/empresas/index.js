import empresa from "models/empresa.js";

// Traduz os erros da consulta de CNPJ em resposta. Devolve false para erro
// que não é da consulta.
function responderErro(erro, response) {
  if (erro instanceof empresa.ErroCnpjInvalido) {
    response.status(400).json({ erro: erro.message });
    return true;
  }

  if (erro instanceof empresa.ErroCnpjNaoEncontrado) {
    response.status(404).json({ erro: erro.message });
    return true;
  }

  if (erro instanceof empresa.ErroLimiteDeUso) {
    if (erro.segundosParaTentarDeNovo !== null) {
      response.setHeader("Retry-After", String(erro.segundosParaTentarDeNovo));
    }

    response.status(503).json({ erro: erro.message });
    return true;
  }

  if (erro instanceof empresa.ErroFonteIndisponivel) {
    response.status(502).json({
      erro: "A consulta de CNPJ está fora do ar. Tente de novo em alguns minutos.",
    });
    return true;
  }

  return false;
}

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
    if (!responderErro(erro, response)) throw erro;
  }
}

export default empresas;
