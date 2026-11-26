const database = require("../infra/database.js");

// Quem usa o Shoyu. Não tem cadastro separado: a primeira vez que a pessoa
// entra (pelo Google ou pelo WhatsApp) a conta é criada, e das outras vezes
// é a mesma. Por enquanto Google e telefone são contas diferentes, mesmo
// sendo a mesma pessoa.

// O que a página pode ver do usuário.
function publico(linha) {
  return {
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    telefone: linha.telefone,
  };
}

// Pelo "sub" do Google. Nome e e-mail são atualizados a cada entrada, como
// estão no Google.
async function entrarComGoogle({ googleId, email, nome }) {
  const resultado = await database.query({
    text: `
      INSERT INTO usuarios (google_id, email, nome)
      VALUES ($1, $2, $3)
      ON CONFLICT (google_id) DO UPDATE
        SET email = EXCLUDED.email, nome = EXCLUDED.nome, atualizado_em = now()
      RETURNING *;
    `,
    values: [googleId, email, nome],
  });

  return publico(resultado.rows[0]);
}

// Pelo telefone confirmado no WhatsApp (E.164).
async function entrarComTelefone(telefone) {
  const resultado = await database.query({
    text: `
      INSERT INTO usuarios (telefone)
      VALUES ($1)
      ON CONFLICT (telefone) DO UPDATE SET atualizado_em = now()
      RETURNING *;
    `,
    values: [telefone],
  });

  return publico(resultado.rows[0]);
}

exports.publico = publico;
exports.entrarComGoogle = entrarComGoogle;
exports.entrarComTelefone = entrarComTelefone;
