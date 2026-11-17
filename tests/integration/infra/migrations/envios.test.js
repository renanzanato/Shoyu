const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const TELEFONE = "+5500000000101";
const EDITAL = "teste-migration-envios";

async function apagarDadosDeTeste() {
  await database.query({
    text: "DELETE FROM contatos WHERE telefone = $1;",
    values: [TELEFONE],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [EDITAL],
  });
}

beforeEach(apagarDadosDeTeste);
afterAll(apagarDadosDeTeste);

async function criarContatoEEdital() {
  const contato = await database.query({
    text: `
      INSERT INTO contatos (telefone, consentimento_em)
      VALUES ($1, now())
      RETURNING id;
    `,
    values: [TELEFONE],
  });
  const edital = await database.query({
    text: `
      INSERT INTO editais (numero_controle_pncp, dados_pncp)
      VALUES ($1, '{}')
      RETURNING id;
    `,
    values: [EDITAL],
  });

  return { contatoId: contato.rows[0].id, editalId: edital.rows[0].id };
}

function inserirEnvio(contatoId, editalId) {
  return database.query({
    text: `
      INSERT INTO envios (contato_id, edital_id)
      VALUES ($1, $2)
      RETURNING *;
    `,
    values: [contatoId, editalId],
  });
}

async function contarEnvios(contatoId) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM envios WHERE contato_id = $1;",
    values: [contatoId],
  });

  return resultado.rows[0].total;
}

test("tem só as colunas combinadas", async () => {
  // Lista fechada de propósito (LGPD): guarda qual edital foi para qual
  // contato, não a mensagem.
  const resultado = await database.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'envios';
  `);

  expect(
    Object.fromEntries(
      resultado.rows.map((linha) => [linha.column_name, linha.data_type]),
    ),
  ).toEqual({
    contato_id: "uuid",
    edital_id: "uuid",
    enviado_em: "timestamp with time zone",
  });
});

test("registra quando o edital foi para o contato", async () => {
  const { contatoId, editalId } = await criarContatoEEdital();

  const envio = (await inserirEnvio(contatoId, editalId)).rows[0];

  expect(envio).toEqual({
    contato_id: contatoId,
    edital_id: editalId,
    enviado_em: expect.any(Date),
  });
});

test("o mesmo edital não vai duas vezes para o mesmo contato", async () => {
  const { contatoId, editalId } = await criarContatoEEdital();

  await inserirEnvio(contatoId, editalId);

  await expect(inserirEnvio(contatoId, editalId)).rejects.toThrow(
    /envios_pkey/,
  );
});

test("apagar o contato apaga os envios dele", async () => {
  const { contatoId, editalId } = await criarContatoEEdital();

  await inserirEnvio(contatoId, editalId);
  await database.query({
    text: "DELETE FROM contatos WHERE id = $1;",
    values: [contatoId],
  });

  expect(await contarEnvios(contatoId)).toBe(0);
});

test("apagar o edital apaga os envios dele", async () => {
  const { contatoId, editalId } = await criarContatoEEdital();

  await inserirEnvio(contatoId, editalId);
  await database.query({
    text: "DELETE FROM editais WHERE id = $1;",
    values: [editalId],
  });

  expect(await contarEnvios(contatoId)).toBe(0);
});
