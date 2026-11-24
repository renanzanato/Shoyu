// As exigências do edital como ficam guardadas (editais.exigencias, lidas
// por models/exigencias.js) e o que a lista de editais usa delas. Só
// funções puras: o painel (/app) também usa, no navegador.

// Muda quando a leitura muda de um jeito que exige ler de novo os editais já
// lidos. 2: cada exigência diz a qual documento do catálogo se refere
// (models/documentos.js), para o checklist da empresa. 3: junta as
// exigências de todos os arquivos candidatos (a 2 parava no primeiro que
// trazia alguma e perdia as que só o TR pede), cada uma com o seu arquivo.
const VERSAO = 3;

// O que a lista de editais precisa para dizer quantos documentos faltam:
// as exigências só com categoria, documento e descrição (sem trecho nem
// página), ou null se o edital não foi lido nesta VERSAO ou não trouxe a
// lista de exigências.
function paraLista(guardado) {
  if (guardado?.versao !== VERSAO || guardado.situacao !== "lidas") {
    return null;
  }

  return guardado.exigencias.map(({ categoria, documento, descricao }) => ({
    categoria,
    documento,
    descricao,
  }));
}

exports.VERSAO = VERSAO;
exports.paraLista = paraLista;
