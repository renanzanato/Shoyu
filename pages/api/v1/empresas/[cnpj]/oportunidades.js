import certidoes from "models/certidoes.js";
import edital from "models/edital.js";
import empresa from "models/empresa.js";
import filtro from "models/filtro.js";
import oportunidade from "models/oportunidade.js";
import paginacaoDaUrl from "models/paginacao.js";

// GET /api/v1/empresas/<cnpj>/oportunidades?uf=SP&prazo_dias=15&pagina=1
//
// Lista os editais abertos que interessam a uma empresa já cadastrada (POST
// /api/v1/empresas), pelos ramos, UFs e palavras-chave dela (ver
// models/oportunidade.js). Aceita os mesmos filtros da consulta de editais;
// `uf` troca as UFs da empresa. Cada edital traz `motivos`: por que combinou.
async function oportunidades(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");

    return response.status(405).json({ erro: "Método não permitido." });
  }

  const { cnpj, pagina, por_pagina, ...entrada } = request.query;

  let cnpjLimpo;

  try {
    cnpjLimpo = empresa.validarCnpj(cnpj);
  } catch (erro) {
    if (!(erro instanceof empresa.ErroCnpjInvalido)) throw erro;

    return response.status(400).json({ erro: erro.message });
  }

  const { paginacao, erros } = paginacaoDaUrl.ler({ pagina, por_pagina });
  let filtros;

  try {
    filtros = filtro.validar(entrada);
  } catch (erro) {
    if (!(erro instanceof filtro.ErroDeValidacao)) throw erro;

    erros.push(...erro.erros);
  }

  if (erros.length > 0) {
    return response
      .status(400)
      .json({ erro: "Filtros inválidos.", detalhes: erros });
  }

  const cadastrada = await empresa.buscarPorCnpj(cnpjLimpo);

  if (cadastrada === null) {
    return response.status(404).json({
      erro: "Empresa não cadastrada. Cadastre pelo POST /api/v1/empresas.",
    });
  }

  const resultado = await oportunidade.listar(cadastrada, {
    filtros,
    ...paginacao,
  });

  response.status(200).json({
    empresa: empresa.paraResposta(cadastrada),
    ...paginacaoDaUrl.resposta(resultado.total, paginacao),
    // Os filtros como foram aplicados: os da URL e os da empresa.
    filtros: {
      ...filtros,
      ramos: cadastrada.ramos,
      ufs: resultado.ufs,
      palavras_chave: cadastrada.palavras_chave,
    },
    motivo_da_lista_vazia: resultado.motivoDaListaVazia,
    // Os que combinam, mas a empresa não pode (ou o Shoyu não confirmou que
    // pode) mandar uma proposta nova agora, cada um com a situação, o
    // motivo e a fonte (models/elegibilidade.js).
    fora_das_novas: resultado.foraDasNovas,
    // As certidões já consultadas (models/certidoes.js): com as exigências
    // de cada edital e as marcações do navegador, o card diz quantos
    // documentos faltam.
    certidoes: await certidoes.daEmpresa(cadastrada.cnpj),
    // Falta certidão válida e a consulta não foi feita há pouco: a página
    // consulta sozinha (POST /api/v1/empresas/<cnpj>/certidoes) assim que
    // acha a empresa, sem esperar a pessoa abrir um edital.
    consultar_certidoes:
      (await certidoes.aConsultar(cadastrada.cnpj)).length > 0,
    editais: resultado.editais.map((encontrado) => ({
      ...encontrado,
      ramos: edital.ramosComNome(encontrado.ramos),
    })),
  });
}

export default oportunidades;
