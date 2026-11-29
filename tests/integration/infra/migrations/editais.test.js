const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");

const NUMERO_DE_TESTE = "teste-migration-editais";

async function apagarEditalDeTeste() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
    values: [NUMERO_DE_TESTE],
  });
}

async function inserirEditalDeTeste() {
  return database.query({
    text: `
      INSERT INTO editais (numero_controle_pncp, dados_pncp)
      VALUES ($1, $2)
      RETURNING *;
    `,
    values: [NUMERO_DE_TESTE, { numeroControlePNCP: NUMERO_DE_TESTE }],
  });
}

beforeEach(apagarEditalDeTeste);
afterAll(apagarEditalDeTeste);

// numeroControlePNCP -> numero_controle_pncp
function nomeDaColuna(campo) {
  return campo.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

async function tiposDasColunas() {
  const resultado = await database.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'editais';
  `);

  return Object.fromEntries(
    resultado.rows.map((linha) => [linha.column_name, linha.data_type]),
  );
}

async function indices() {
  const resultado = await database.query(`
    SELECT indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'editais';
  `);

  return resultado.rows.map((linha) => linha.indexdef);
}

test("tem uma coluna para cada campo do converter, mais as de controle", async () => {
  const camposDoConverter = Object.keys(edital.converter({}));

  const esperadas = [
    "id",
    ...camposDoConverter.map(nomeDaColuna),
    "dados_pncp",
    "criado_em",
    "atualizado_em",
    "detalhes_coletados_em",
    "arquivos_coletados_em",
    "detalhes_falhou_em",
    "busca",
    "ramos",
    "resumo",
    "resumo_gerado_em",
    "resumo_modelo",
    "resumo_hash",
    "exigencias",
  ];

  const colunas = Object.keys(await tiposDasColunas());

  expect(colunas.sort()).toEqual(esperadas.sort());
});

test("tem as colunas do resumo com IA, vazias no edital novo", async () => {
  expect(await tiposDasColunas()).toMatchObject({
    resumo: "jsonb",
    resumo_gerado_em: "timestamp with time zone",
    resumo_modelo: "text",
    resumo_hash: "text",
  });
});

test("as colunas têm os tipos certos", async () => {
  expect(await tiposDasColunas()).toMatchObject({
    numero_controle_pncp: "text",
    ano_compra: "integer",
    srp: "boolean",
    valor_total_estimado: "numeric",
    valor_total_homologado: "numeric",
    data_abertura_proposta: "timestamp with time zone",
    data_encerramento_proposta: "timestamp with time zone",
    data_publicacao_pncp: "timestamp with time zone",
    data_inclusao: "timestamp with time zone",
    data_atualizacao: "timestamp with time zone",
    data_atualizacao_global: "timestamp with time zone",
    unidade_uf_sigla: "text",
    fontes_orcamentarias: "jsonb",
    dados_pncp: "jsonb",
    criado_em: "timestamp with time zone",
    atualizado_em: "timestamp with time zone",
    detalhes_coletados_em: "timestamp with time zone",
    arquivos_coletados_em: "timestamp with time zone",
    detalhes_falhou_em: "timestamp with time zone",
  });
});

test("guarda o JSON bruto do PNCP e preenche criado_em e atualizado_em", async () => {
  const antes = new Date();
  const resultado = await inserirEditalDeTeste();
  const inserido = resultado.rows[0];

  expect(inserido.dados_pncp).toEqual({ numeroControlePNCP: NUMERO_DE_TESTE });
  expect(inserido.fontes_orcamentarias).toEqual([]);
  expect(inserido.criado_em).toBeInstanceOf(Date);
  expect(inserido.atualizado_em).toEqual(inserido.criado_em);
  // Folga de 1 minuto para diferença entre o relógio do banco e o do teste.
  expect(Math.abs(inserido.criado_em - antes)).toBeLessThan(60000);
});

test("numero_controle_pncp não pode repetir", async () => {
  await inserirEditalDeTeste();

  await expect(inserirEditalDeTeste()).rejects.toMatchObject({
    code: "23505", // unique_violation
  });
});

test("numero_controle_pncp e dados_pncp são obrigatórios", async () => {
  await expect(
    database.query("INSERT INTO editais (dados_pncp) VALUES ('{}');"),
  ).rejects.toMatchObject({
    code: "23502", // not_null_violation
  });

  await expect(
    database.query({
      text: "INSERT INTO editais (numero_controle_pncp) VALUES ($1);",
      values: [NUMERO_DE_TESTE],
    }),
  ).rejects.toMatchObject({ code: "23502" });
});

test("tem índices no prazo da proposta e na UF", async () => {
  const definicoes = await indices();

  expect(definicoes).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/\(data_encerramento_proposta\)$/),
      expect.stringMatching(/\(unidade_uf_sigla\)$/),
    ]),
  );
});
