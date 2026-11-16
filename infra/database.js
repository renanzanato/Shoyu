const { Client } = require("pg");

// Abre uma conexão por consulta e sempre a fecha, mesmo se a conexão ou a
// consulta falharem.
async function query(consulta) {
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
