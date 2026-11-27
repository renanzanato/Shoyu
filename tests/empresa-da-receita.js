// Monta a empresa no formato que o Shoyu grava, pela consulta pública, com a
// fonte simulada. Os testes que precisam de um CNPJ que não existe de
// verdade trocam o cnpj depois.
const cnpj = require("../infra/cnpj.js");
const empresa = require("../models/empresa.js");

async function empresaDaReceita(dados) {
  const espiao = jest.spyOn(cnpj, "buscarEmpresa").mockResolvedValue(dados);

  try {
    return await empresa.consultar(dados.cnpj);
  } finally {
    espiao.mockRestore();
  }
}

module.exports = { empresaDaReceita };
