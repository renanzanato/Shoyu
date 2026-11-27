const { aplicarAmbienteDeTeste } = require("../../infra/ambiente-de-teste.js");
const { verificarServidorDeTeste } = require("../ambiente.js");
const { migrarBancoDeTeste } = require("../../infra/banco-de-teste.js");

module.exports = async function globalSetup() {
  aplicarAmbienteDeTeste();

  await verificarServidorDeTeste();
  await migrarBancoDeTeste();
};
