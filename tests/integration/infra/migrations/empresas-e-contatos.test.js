const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

// CNPJs e telefones só destes testes, apagados antes e depois de cada um.
const CNPJS = ["TESTE000000100", "TESTE000000200"];
const TELEFONES = ["+5500000000001", "+5500000000002"];

async function apagarDadosDeTeste() {
  await database.query({
    text: "DELETE FROM contatos WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [CNPJS],
  });
}

beforeEach(apagarDadosDeTeste);
afterAll(apagarDadosDeTeste);

async function inserir(tabela, campos) {
  const colunas = Object.keys(campos);
  const posicoes = colunas.map((_, indice) => `$${indice + 1}`);

  const resultado = await database.query({
    text: `
      INSERT INTO ${tabela} (${colunas.join(", ")})
      VALUES (${posicoes.join(", ")})
      RETURNING *;
    `,
    values: Object.values(campos),
  });

  return resultado.rows[0];
}

function inserirEmpresa(campos = {}) {
  return inserir("empresas", { cnpj: CNPJS[0], ...campos });
}

function inserirContato(campos = {}) {
  return inserir("contatos", {
    telefone: TELEFONES[0],
    consentimento_em: new Date("2026-11-17T10:00:00-03:00"),
    ...campos,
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

describe("empresas", () => {
  test("tem só as colunas combinadas", async () => {
    // Lista fechada de propósito (LGPD): nada de sócios, e-mail, telefone ou
    // a resposta inteira da Receita. Coluna nova precisa passar por aqui.
    expect(await tiposDasColunas("empresas")).toEqual({
      id: "uuid",
      cnpj: "text",

      // Dados públicos, no formato do converter de models/empresa.js.
      razao_social: "text",
      nome_fantasia: "text",
      cnae_principal_codigo: "text",
      cnae_principal_descricao: "text",
      cnaes_secundarios: "jsonb",
      uf_sigla: "text",
      municipio_nome: "text",
      codigo_ibge: "text",
      situacao_cadastral_id: "integer",
      situacao_cadastral_nome: "text",
      porte_id: "integer",
      porte_nome: "text",
      pode_licitar: "boolean",
      dados_publicos_em: "timestamp with time zone",

      // O que a empresa quer receber.
      ramos: "ARRAY",
      ufs_de_interesse: "ARRAY",
      palavras_chave: "ARRAY",

      criado_em: "timestamp with time zone",
      atualizado_em: "timestamp with time zone",
      sancoes: "jsonb",
      sancoes_conferidas_em: "timestamp with time zone",
    });
  });

  test("empresa nova começa sem ramos, UFs e palavras-chave", async () => {
    const empresa = await inserirEmpresa();

    expect(empresa).toMatchObject({
      cnpj: CNPJS[0],
      cnaes_secundarios: [],
      pode_licitar: false,
      ramos: [],
      ufs_de_interesse: [],
      palavras_chave: [],
    });
    expect(empresa.dados_publicos_em).toBeInstanceOf(Date);
  });

  test("guarda ramos, UFs de interesse e palavras-chave próprias", async () => {
    const empresa = await inserirEmpresa({
      ramos: ["saude", "epi"],
      ufs_de_interesse: ["SP", "MG"],
      palavras_chave: ["seringa", "luva nitrílica"],
    });

    expect(empresa).toMatchObject({
      ramos: ["saude", "epi"],
      ufs_de_interesse: ["SP", "MG"],
      palavras_chave: ["seringa", "luva nitrílica"],
    });
  });

  test("o CNPJ não se repete", async () => {
    await inserirEmpresa();

    await expect(inserirEmpresa()).rejects.toThrow(/empresas_cnpj_key/);
  });

  test("o CNPJ fica sem pontuação, como sai do validarCnpj", async () => {
    await expect(
      inserirEmpresa({ cnpj: "26.546.841/0001-92" }),
    ).rejects.toThrow(/empresas_cnpj_check/);
  });

  test("UF de interesse precisa ser uma UF de verdade", async () => {
    await expect(
      inserirEmpresa({ ufs_de_interesse: ["SP", "XX"] }),
    ).rejects.toThrow(/empresas_ufs_de_interesse_check/);
  });
});

describe("contatos", () => {
  test("tem só as colunas combinadas", async () => {
    // Lista fechada de propósito (LGPD): o telefone é dado pessoal, e é o
    // único. Nada de nome, foto ou histórico das conversas.
    expect(await tiposDasColunas("contatos")).toEqual({
      id: "uuid",
      telefone: "text",
      empresa_id: "uuid",
      consentimento_em: "timestamp with time zone",
      status: "text",
      saiu_em: "timestamp with time zone",
      estado_conversa: "text",
      criado_em: "timestamp with time zone",
      atualizado_em: "timestamp with time zone",
    });
  });

  test("contato novo está ativo, ainda sem empresa", async () => {
    const contato = await inserirContato();

    expect(contato).toMatchObject({
      telefone: TELEFONES[0],
      empresa_id: null,
      consentimento_em: new Date("2026-11-17T10:00:00-03:00"),
      status: "ativo",
      saiu_em: null,
      estado_conversa: "aguardando_cnpj",
    });
  });

  test("pertence a uma empresa", async () => {
    const empresa = await inserirEmpresa();
    const contato = await inserirContato({ empresa_id: empresa.id });

    expect(contato.empresa_id).toBe(empresa.id);
  });

  test("uma empresa pode ter mais de um contato", async () => {
    const empresa = await inserirEmpresa();

    await inserirContato({ empresa_id: empresa.id });
    await expect(
      inserirContato({ telefone: TELEFONES[1], empresa_id: empresa.id }),
    ).resolves.toMatchObject({ empresa_id: empresa.id });
  });

  test("a empresa precisa existir", async () => {
    await expect(
      inserirContato({ empresa_id: "00000000-0000-0000-0000-000000000000" }),
    ).rejects.toThrow(/contatos_empresa_id_fkey/);
  });

  test("apagar a empresa deixa o contato sem empresa", async () => {
    const empresa = await inserirEmpresa();
    const contato = await inserirContato({ empresa_id: empresa.id });

    await database.query({
      text: "DELETE FROM empresas WHERE id = $1;",
      values: [empresa.id],
    });

    const resultado = await database.query({
      text: "SELECT empresa_id FROM contatos WHERE id = $1;",
      values: [contato.id],
    });

    expect(resultado.rows[0].empresa_id).toBeNull();
  });

  test("o telefone não se repete", async () => {
    await inserirContato();

    await expect(inserirContato()).rejects.toThrow(/contatos_telefone_key/);
  });

  test("o telefone fica no formato internacional (+55...)", async () => {
    await expect(
      inserirContato({ telefone: "(11) 99999-8888" }),
    ).rejects.toThrow(/contatos_telefone_check/);
  });

  test("sem data do consentimento não há contato", async () => {
    await expect(inserirContato({ consentimento_em: null })).rejects.toThrow(
      /consentimento_em/,
    );
  });

  test("o status só pode ser ativo ou saiu", async () => {
    await expect(inserirContato({ status: "bloqueado" })).rejects.toThrow(
      /contatos_status_check/,
    );
  });

  test("quem saiu tem a data em que saiu, e só quem saiu", async () => {
    await expect(
      inserirContato({ status: "saiu", saiu_em: new Date() }),
    ).resolves.toMatchObject({ status: "saiu" });

    await expect(
      inserirContato({ telefone: TELEFONES[1], status: "saiu" }),
    ).rejects.toThrow(/contatos_saiu_em_check/);

    await expect(
      inserirContato({ telefone: TELEFONES[1], saiu_em: new Date() }),
    ).rejects.toThrow(/contatos_saiu_em_check/);
  });
});
