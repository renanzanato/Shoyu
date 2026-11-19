const empresa = require("./empresa.js");

// Traduz os erros da consulta de CNPJ em resposta. Devolve false para erro
// que não é da consulta.
function responderErroDeCnpj(erro, response) {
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

module.exports = responderErroDeCnpj;
