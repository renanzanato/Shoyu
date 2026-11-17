const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-migration-itens-";

async function apagarEditaisDeTeste() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(apagarEditaisDeTeste);
afterAll(apagarEditaisDeTeste);

async function inserirEdital(nome) {
  const resultado = await database.query({
    text: `
      INSERT INTO editais (numero_controle_pncp, dados_pncp)
      VALUES ($1, '{}')
      RETURNING id;
    `,
    values: [PREFIXO + nome],
  });

  return resultado.rows[0].id;
}

function inserirItem(editalId, numeroItem) {
  return database.query({
    text: `
      INSERT INTO itens (edital_id, numero_item, dados_pncp)
      VALUES ($1, $2, '{}')
      RETURNING *;
    `,
    values: [editalId, numeroItem],
  });
}

function inserirArquivo(editalId, sequencialDocumento) {
  return database.query({
    text: `
      INSERT INTO arquivos (edital_id, sequencial_documento, dados_pncp)
      VALUES ($1, $2, '{}')
      RETURNING *;
    `,
    values: [editalId, sequencialDocumento],
  });
}

async function tiposDasColunas(tabela) {
  const resultado = await database.query({
    text: `
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1;
    `,
    values: [tabela],
  });

  return Object.fromEntries(
    resultado.rows.map((linha) => [linha.column_name, linha.data_type]),
  );
}

async function contar(tabela, editalId) {
  const resultado = await database.query({
    text: `SELECT count(*)::int AS total FROM ${tabela} WHERE edital_id = $1;`,
    values: [editalId],
  });

  return resultado.rows[0].total;
}

const EDITAL_QUE_NAO_EXISTE = "00000000-0000-4000-8000-000000000000";

// Códigos de erro do Postgres.
const CHAVE_ESTRANGEIRA = "23503";
const VALOR_REPETIDO = "23505";
const CAMPO_OBRIGATORIO = "23502";

describe("tabela itens", () => {
  test("tem as colunas do item com os tipos certos", async () => {
    expect(await tiposDasColunas("itens")).toEqual({
      id: "uuid",
      edital_id: "uuid",
      numero_item: "integer",
      descricao: "text",
      quantidade: "numeric",
      valor_unitario_estimado: "numeric",
      valor_total: "numeric",
      unidade_medida: "text",
      material_ou_servico: "text",
      orcamento_sigiloso: "boolean",
      tipo_beneficio: "integer",
      tipo_beneficio_nome: "text",
      catalogo_codigo_item: "text",
      ncm_nbs_codigo: "text",
      dados_pncp: "jsonb",
      criado_em: "timestamp with time zone",
      atualizado_em: "timestamp with time zone",
    });
  });

  test("guarda um item ligado ao edital", async () => {
    const editalId = await inserirEdital("a");

    const resultado = await database.query({
      text: `
        INSERT INTO itens (
          edital_id, numero_item, descricao, quantidade,
          valor_unitario_estimado, valor_total, unidade_medida,
          material_ou_servico, dados_pncp
        )
        VALUES ($1, 212776, 'BATATA, do reino', 60, 8.23, 493.8, 'Kg', 'M', '{}')
        RETURNING *;
      `,
      values: [editalId],
    });

    expect(resultado.rows[0]).toMatchObject({
      edital_id: editalId,
      numero_item: 212776,
      descricao: "BATATA, do reino",
      // O pg devolve numeric como texto para não perder precisão.
      quantidade: "60",
      valor_unitario_estimado: "8.23",
      valor_total: "493.8",
      unidade_medida: "Kg",
      material_ou_servico: "M",
    });
    expect(resultado.rows[0].criado_em).toBeInstanceOf(Date);
    expect(resultado.rows[0].atualizado_em).toEqual(
      resultado.rows[0].criado_em,
    );
  });

  test("não aceita item de edital que não existe", async () => {
    await expect(inserirItem(EDITAL_QUE_NAO_EXISTE, 1)).rejects.toMatchObject({
      code: CHAVE_ESTRANGEIRA,
    });
  });

  test("edital, número do item e JSON bruto são obrigatórios", async () => {
    const editalId = await inserirEdital("a");

    for (const consulta of [
      "INSERT INTO itens (numero_item, dados_pncp) VALUES (1, '{}');",
      {
        text: "INSERT INTO itens (edital_id, dados_pncp) VALUES ($1, '{}');",
        values: [editalId],
      },
      {
        text: "INSERT INTO itens (edital_id, numero_item) VALUES ($1, 1);",
        values: [editalId],
      },
    ]) {
      await expect(database.query(consulta)).rejects.toMatchObject({
        code: CAMPO_OBRIGATORIO,
      });
    }
  });

  test("o mesmo número de item não repete no mesmo edital", async () => {
    const editalId = await inserirEdital("a");

    await inserirItem(editalId, 1);

    await expect(inserirItem(editalId, 1)).rejects.toMatchObject({
      code: VALOR_REPETIDO,
    });
  });

  test("editais diferentes podem ter o mesmo número de item", async () => {
    const primeiro = await inserirEdital("a");
    const segundo = await inserirEdital("b");

    await inserirItem(primeiro, 1);
    await inserirItem(segundo, 1);

    expect(await contar("itens", primeiro)).toBe(1);
    expect(await contar("itens", segundo)).toBe(1);
  });

  test("só aceita M ou S em material_ou_servico", async () => {
    const editalId = await inserirEdital("a");

    await expect(
      database.query({
        text: `
          INSERT INTO itens (edital_id, numero_item, material_ou_servico, dados_pncp)
          VALUES ($1, 1, 'X', '{}');
        `,
        values: [editalId],
      }),
    ).rejects.toMatchObject({ code: "23514" }); // check_violation
  });
});

describe("tabela arquivos", () => {
  test("tem as colunas do arquivo com os tipos certos", async () => {
    expect(await tiposDasColunas("arquivos")).toEqual({
      id: "uuid",
      edital_id: "uuid",
      sequencial_documento: "integer",
      titulo: "text",
      tipo_documento_id: "integer",
      tipo_documento_nome: "text",
      url: "text",
      data_publicacao_pncp: "timestamp with time zone",
      dados_pncp: "jsonb",
      criado_em: "timestamp with time zone",
      atualizado_em: "timestamp with time zone",
    });
  });

  test("guarda um arquivo ligado ao edital", async () => {
    const editalId = await inserirEdital("a");

    const resultado = await database.query({
      text: `
        INSERT INTO arquivos (
          edital_id, sequencial_documento, titulo, tipo_documento_id,
          tipo_documento_nome, url, dados_pncp
        )
        VALUES ($1, 2, '12.tr.pdf', 4, 'Termo de Referência', $2, '{}')
        RETURNING *;
      `,
      values: [editalId, "https://pncp.gov.br/pncp-api/v1/arquivos/2"],
    });

    expect(resultado.rows[0]).toMatchObject({
      edital_id: editalId,
      sequencial_documento: 2,
      titulo: "12.tr.pdf",
      tipo_documento_id: 4,
      tipo_documento_nome: "Termo de Referência",
      url: "https://pncp.gov.br/pncp-api/v1/arquivos/2",
    });
  });

  test("não aceita arquivo de edital que não existe", async () => {
    await expect(
      inserirArquivo(EDITAL_QUE_NAO_EXISTE, 1),
    ).rejects.toMatchObject({ code: CHAVE_ESTRANGEIRA });
  });

  test("o mesmo arquivo não repete no mesmo edital", async () => {
    const editalId = await inserirEdital("a");

    await inserirArquivo(editalId, 1);

    await expect(inserirArquivo(editalId, 1)).rejects.toMatchObject({
      code: VALOR_REPETIDO,
    });
  });
});

test("apagar um edital apaga os itens e arquivos dele, e só os dele", async () => {
  const apagado = await inserirEdital("apagado");
  const mantido = await inserirEdital("mantido");

  for (const editalId of [apagado, mantido]) {
    await inserirItem(editalId, 1);
    await inserirItem(editalId, 2);
    await inserirArquivo(editalId, 1);
  }

  await database.query({
    text: "DELETE FROM editais WHERE id = $1;",
    values: [apagado],
  });

  expect(await contar("itens", apagado)).toBe(0);
  expect(await contar("arquivos", apagado)).toBe(0);
  expect(await contar("itens", mantido)).toBe(2);
  expect(await contar("arquivos", mantido)).toBe(1);
});
