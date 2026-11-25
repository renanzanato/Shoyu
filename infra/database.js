const { Client } = require("pg");
const { validarNomeDoBancoDeTeste } = require("./ambiente-de-teste.js");

// Abre uma conexão por consulta e sempre a fecha, mesmo se a conexão ou a
// consulta falharem.
async function query(consulta) {
  if (process.env.SHOYU_MODO_DE_TESTE === "1") {
    validarNomeDoBancoDeTeste(process.env.POSTGRES_DB);
  }

  const cliente = new Client({
    host: process.env.POSTGRES_HOST,
    port: process.env.POSTGRES_PORT,
    user: process.env.POSTGRES_USER,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
  });

  try {
    await cliente.connect();

    return await cliente.query(consulta);
  } finally {
    await cliente.end();
  }
}

exports.query = query;
