const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const CNPJ = "00000000000372";
const GOOGLE_ID = "teste-migration-documentos-empresa";

async function limpar() {
  await database.query({
    text: "DELETE FROM usuarios WHERE google_id = $1;",
    values: [GOOGLE_ID],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
}

beforeEach(limpar);
afterAll(limpar);

async function criarUsuarioEEmpresa() {
  const empresa = await database.query({
    text: "INSERT INTO empresas (cnpj) VALUES ($1) RETURNING id;",
    values: [CNPJ],
  });
  const usuario = await database.query({
    text: "INSERT INTO usuarios (google_id, empresa_id) VALUES ($1, $2) RETURNING id;",
    values: [GOOGLE_ID, empresa.rows[0].id],
  });

  return { empresaId: empresa.rows[0].id, usuarioId: usuario.rows[0].id };
}

function inserir({ empresaId, usuarioId }, tipo = "certidao_federal") {
  return database.query({
    text: `
      INSERT INTO documentos_empresa
        (empresa_id, usuario_id, tipo, arquivo, nome_arquivo, validade)
      VALUES ($1, $2, $3, $4, 'certidao.pdf', '2027-03-31');
    `,
    values: [empresaId, usuarioId, tipo, Buffer.from("%PDF-1.4 teste")],
  });
}

async function total(empresaId) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM documentos_empresa WHERE empresa_id = $1;",
    values: [empresaId],
  });

  return resultado.rows[0].total;
}

// A situação (válida, vencida...) não é coluna: é sempre calculada.
test("documentos_empresa: lista fechada de colunas, sem a situação", async () => {
  const resultado = await database.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'documentos_empresa'
    ORDER BY column_name;
  `);

  expect(resultado.rows.map(({ column_name }) => column_name)).toEqual([
    "arquivo",
    "empresa_id",
    "enviado_em",
    "id",
    "nome_arquivo",
    "tipo",
    "usuario_id",
    "validade",
  ]);
});

test("um arquivo por tipo de documento", async () => {
  const ids = await criarUsuarioEEmpresa();
  await inserir(ids);

  await expect(inserir(ids)).rejects.toThrow(/documentos_empresa_um_por_tipo/);
  await inserir(ids, "balanco");
  expect(await total(ids.empresaId)).toBe(2);
});

test("apagar a empresa apaga os documentos dela", async () => {
  const ids = await criarUsuarioEEmpresa();
  await inserir(ids);

  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });

  expect(await total(ids.empresaId)).toBe(0);
});

test("apagar a conta apaga os arquivos que a pessoa enviou", async () => {
  const ids = await criarUsuarioEEmpresa();
  await inserir(ids);

  await database.query({
    text: "DELETE FROM usuarios WHERE id = $1;",
    values: [ids.usuarioId],
  });

  expect(await total(ids.empresaId)).toBe(0);
});
