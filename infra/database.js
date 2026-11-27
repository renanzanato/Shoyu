const { Client } = require("pg");
const { validarNomeDoBancoDeTeste } = require("./ambiente-de-teste.js");

function criarCliente() {
  if (process.env.SHOYU_MODO_DE_TESTE === "1") {
    validarNomeDoBancoDeTeste(process.env.POSTGRES_DB);
  }

  return new Client({
    host: process.env.POSTGRES_HOST,
    port: process.env.POSTGRES_PORT,
    user: process.env.POSTGRES_USER,
    database: process.env.POSTGRES_DB,
    password: process.env.POSTGRES_PASSWORD,
  });
}

// Abre uma conexão por consulta e sempre a fecha, mesmo se a conexão ou a
// consulta falharem.
async function query(consulta) {
  const cliente = criarCliente();

  try {
    await cliente.connect();

    return await cliente.query(consulta);
  } finally {
    await cliente.end();
  }
}

// Executa um bloco de consultas em uma transação dedicada (BEGIN/COMMIT ou
// ROLLBACK em caso de falha), sempre fechando a conexão ao terminar.
async function transacao(executar) {
  const cliente = criarCliente();
  let iniciada = false;

  try {
    await cliente.connect();
    await cliente.query("BEGIN;");
    iniciada = true;

    const tx = {
      query: (consulta) => cliente.query(consulta),
    };
    const resultado = await executar(tx);

    await cliente.query("COMMIT;");
    iniciada = false;

    return resultado;
  } catch (erro) {
    if (iniciada) {
      try {
        await cliente.query("ROLLBACK;");
      } catch {
        // Preserva o erro original se o ROLLBACK também falhar.
      }
    }

    throw erro;
  } finally {
    await cliente.end();
  }
}

exports.query = query;
exports.transacao = transacao;
