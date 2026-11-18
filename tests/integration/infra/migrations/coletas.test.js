const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

let idsDeTeste = [];

async function inserirColeta(campos = {}) {
  const colunas = Object.keys(campos);
  const posicoes = colunas.map((_, indice) => `$${indice + 1}`);

  const resultado = await database.query({
    text:
      colunas.length === 0
        ? "INSERT INTO coletas DEFAULT VALUES RETURNING *;"
        : `
          INSERT INTO coletas (${colunas.join(", ")})
          VALUES (${posicoes.join(", ")})
          RETURNING *;
        `,
    values: Object.values(campos),
  });

  idsDeTeste.push(resultado.rows[0].id);

  return resultado.rows[0];
}

afterEach(async () => {
  await database.query({
    text: "DELETE FROM coletas WHERE id = ANY($1);",
    values: [idsDeTeste],
  });

  idsDeTeste = [];
});

test("tem as colunas da coleta incremental e das medições", async () => {
  const resultado = await database.query(`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'coletas';
  `);

  const tipos = Object.fromEntries(
    resultado.rows.map((linha) => [linha.column_name, linha.data_type]),
  );

  expect(tipos).toMatchObject({
    modo: "text",
    data_inicial: "date",
    data_final: "date",
    plano: "jsonb",
    total_registros: "integer",
    ignorados: "integer",
    chamadas: "integer",
    recusas_429: "integer",
    tempos_esgotados: "integer",
  });
  // Os contadores de resumo saíram: a coleta não chama mais a IA.
  expect(tipos).not.toHaveProperty("resumos_gerados");
  expect(tipos).not.toHaveProperty("resumos_pulados");
  expect(tipos).not.toHaveProperty("resumos_com_erro");
});

test("coleta nova é completa, com as medições zeradas", async () => {
  const coleta = await inserirColeta();

  expect(coleta).toMatchObject({
    modo: "completa",
    data_inicial: null,
    data_final: null,
    plano: null,
    total_registros: null,
    ignorados: 0,
    chamadas: 0,
    recusas_429: 0,
    tempos_esgotados: 0,
  });
});

test("o modo só pode ser completa ou incremental", async () => {
  await expect(inserirColeta({ modo: "incremental" })).resolves.toMatchObject({
    modo: "incremental",
  });

  await expect(inserirColeta({ modo: "parcial" })).rejects.toThrow(
    /coletas_modo_check/,
  );
});
