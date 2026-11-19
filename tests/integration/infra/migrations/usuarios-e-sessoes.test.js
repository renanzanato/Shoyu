const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const TELEFONE = "+5500000000201";
const GOOGLE_ID = "teste-migration-usuarios";

async function apagarDadosDeTeste() {
  await database.query({
    text: "DELETE FROM usuarios WHERE telefone = $1 OR google_id = $2;",
    values: [TELEFONE, GOOGLE_ID],
  });
  await database.query("DELETE FROM empresas WHERE cnpj = '00000000000291';");
}

beforeEach(apagarDadosDeTeste);
afterAll(apagarDadosDeTeste);

async function colunas(tabela) {
  const resultado = await database.query({
    text: `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1
      ORDER BY column_name;
    `,
    values: [tabela],
  });

  return resultado.rows.map(({ column_name }) => column_name);
}

// LGPD: só o que o login precisa. Nada de foto, aniversário ou o nome do
// perfil do WhatsApp. Coluna nova aqui é decisão de propósito.
test("usuarios: lista fechada de colunas", async () => {
  expect(await colunas("usuarios")).toEqual([
    "atualizado_em",
    "criado_em",
    "documentos_marcados",
    "email",
    "empresa_id",
    "google_id",
    "id",
    "nome",
    "telefone",
  ]);
});

test("sessoes guarda só o hash do token, nunca o token", async () => {
  expect(await colunas("sessoes")).toEqual([
    "criada_em",
    "expira_em",
    "id",
    "token_hash",
    "usuario_id",
  ]);
});

test("logins_whatsapp guarda só o hash do segredo do navegador", async () => {
  expect(await colunas("logins_whatsapp")).toEqual([
    "codigo",
    "confirmado_em",
    "criado_em",
    "expira_em",
    "id",
    "segredo_hash",
    "telefone",
    "usado_em",
  ]);
});

test("usuário precisa entrar de algum jeito: Google ou telefone", async () => {
  await expect(
    database.query("INSERT INTO usuarios (nome) VALUES ('Sem login');"),
  ).rejects.toThrow(/usuarios_com_login/);
});

test("telefone no formato internacional (E.164)", async () => {
  await expect(
    database.query({
      text: "INSERT INTO usuarios (telefone) VALUES ($1);",
      values: ["11999998888"],
    }),
  ).rejects.toThrow(/usuarios_telefone_check/);
});

test("apagar o usuário apaga as sessões dele", async () => {
  const usuario = await database.query({
    text: "INSERT INTO usuarios (google_id) VALUES ($1) RETURNING id;",
    values: [GOOGLE_ID],
  });
  const usuarioId = usuario.rows[0].id;

  await database.query({
    text: `
      INSERT INTO sessoes (usuario_id, token_hash, expira_em)
      VALUES ($1, 'hash-de-teste-migration', now() + interval '1 day');
    `,
    values: [usuarioId],
  });

  await apagarDadosDeTeste();

  const sessoes = await database.query({
    text: "SELECT count(*)::int AS total FROM sessoes WHERE usuario_id = $1;",
    values: [usuarioId],
  });
  expect(sessoes.rows[0].total).toBe(0);
});

test("apagar a empresa só desliga o usuário dela, sem apagar a conta", async () => {
  const empresa = await database.query(
    "INSERT INTO empresas (cnpj) VALUES ('00000000000291') RETURNING id;",
  );
  const usuario = await database.query({
    text: "INSERT INTO usuarios (google_id, empresa_id) VALUES ($1, $2) RETURNING id;",
    values: [GOOGLE_ID, empresa.rows[0].id],
  });

  await database.query("DELETE FROM empresas WHERE cnpj = '00000000000291';");

  const depois = await database.query({
    text: "SELECT empresa_id FROM usuarios WHERE id = $1;",
    values: [usuario.rows[0].id],
  });
  expect(depois.rows).toEqual([{ empresa_id: null }]);
});

test("documentos marcados começam vazios", async () => {
  const usuario = await database.query({
    text: "INSERT INTO usuarios (google_id) VALUES ($1) RETURNING documentos_marcados;",
    values: [GOOGLE_ID],
  });

  expect(usuario.rows[0].documentos_marcados).toEqual({});
});
