const {
  aplicarAmbienteDeTeste,
  verificarServidorDeTeste,
} = require("../../infra/ambiente-de-teste.js");
const { migrarBancoDeTeste } = require("../../infra/banco-de-teste.js");

module.exports = async function globalSetup() {
  const ambiente = aplicarAmbienteDeTeste();

  await verificarServidorDeTeste({
    url: ambiente.urlDeTeste,
    bancoEsperado: ambiente.bancoDeTeste,
  });
  await migrarBancoDeTeste();
};
