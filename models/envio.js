const database = require("../infra/database.js");

// Registra que os editais foram mandados para o contato. Edital que ele já
// tinha recebido continua com a data do primeiro envio.
async function registrar(contatoId, editalIds) {
  await database.query({
    text: `
      INSERT INTO envios (contato_id, edital_id)
      SELECT $1, edital_id
      FROM unnest($2::uuid[]) AS edital_id
      ON CONFLICT (contato_id, edital_id) DO NOTHING;
    `,
    values: [contatoId, editalIds],
  });
}

exports.registrar = registrar;
