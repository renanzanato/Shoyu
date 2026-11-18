import infosimples from "infra/infosimples.js";
import certidoes from "models/certidoes.js";
import empresa from "models/empresa.js";

// POST /api/v1/empresas/<cnpj>/certidoes
//
// Consulta as certidões federal, FGTS e trabalhista da empresa (já
// cadastrada) na Infosimples e devolve { certidoes, falhas } (ver
// models/certidoes.js). É POST porque cada consulta custa: um link ou robô
// que só abre a página não gasta nada. O que ainda vale não é consultado de
// novo.

// Cada certidão pode levar até 2 minutos no site oficial (elas vão em
// paralelo).
export const config = { maxDuration: 180 };

async function consultarCertidoes(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  let cnpj;

  try {
    cnpj = empresa.validarCnpj(request.query.cnpj);
  } catch (erro) {
    if (!(erro instanceof empresa.ErroCnpjInvalido)) throw erro;

    return response.status(400).json({ erro: erro.message });
  }

  let resultado;

  try {
    resultado = await certidoes.consultar(cnpj);
  } catch (erro) {
    if (!(erro instanceof infosimples.ErroInfosimplesNaoConfigurada)) {
      throw erro;
    }

    return response.status(503).json({
      erro: "A consulta automática de certidões não está disponível agora. Marque as certidões à mão.",
    });
  }

  if (resultado === null) {
    return response.status(404).json({
      erro: "Empresa não encontrada. Consulte o CNPJ na página inicial primeiro.",
    });
  }

  response.status(200).json(resultado);
}

export default consultarCertidoes;
