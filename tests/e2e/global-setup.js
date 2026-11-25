const {
  aplicarAmbienteDeTeste,
  verificarServidorDeTeste,
} = require("../../infra/ambiente-de-teste.js");
const { migrarBancoDeTeste } = require("../../infra/banco-de-teste.js");

module.exports = async function globalSetup() {
  aplicarAmbienteDeTeste();

  await verificarServidorDeTeste();
  await migrarBancoDeTeste();
};
