const database = require("../../../../infra/database.js");
const empresa = require("../../../../models/empresa.js");
const { empresaDaReceita } = require("../../../empresa-da-receita.js");

// Respostas reais da BrasilAPI (ver docs/fonte-de-cnpj.md).
const ativa = require("../../../fixtures/brasilapi/ativa-26546841000192.json");
const baixada = require("../../../fixtures/brasilapi/baixada-67112284000189.json");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  await limpar();
}, 30000);

afterEach(limpar);

// CNPJs que nunca serão de uma empresa de verdade (o banco só confere o
// formato), para não apagar uma empresa cadastrada no desenvolvimento.
const CNPJ = "ZZSALVAREMP100";
const OUTRO_CNPJ = "ZZSALVAREMP200";

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ, OUTRO_CNPJ]],
  });
}

async function convertida(dados = ativa, cnpj = CNPJ) {
  return { ...(await empresaDaReceita(dados)), cnpj };
}

async function contar(cnpj) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM empresas WHERE cnpj = $1;",
    values: [cnpj],
  });

  return resultado.rows[0].total;
}

test("empresa nova é criada com os dados públicos e os ramos dos CNAEs", async () => {
  const { empresa: salva, criada } = await empresa.salvar(await convertida());

  expect(criada).toBe(true);
  expect(salva).toMatchObject({
    cnpj: CNPJ,
    razao_social: "REI ASSISTENCIA LTDA",
    nome_fantasia: "REI ASSISTENCIA",
    cnae_principal_codigo: "4752100",
    uf_sigla: "SP",
    municipio_nome: "SAO PAULO",
    codigo_ibge: "3550308",
    situacao_cadastral_id: 2,
    situacao_cadastral_nome: "ATIVA",
    porte_id: 3,
    pode_licitar: true,
    ufs_de_interesse: [],
    palavras_chave: [],
  });
  expect(salva.cnaes_secundarios).toEqual(
    (await convertida()).cnaesSecundarios,
  );
  expect(salva.ramos).toEqual(["ti", "alimentacao"]);
  expect(salva.id).toEqual(expect.any(String));
});

test("salvar de novo não duplica pelo CNPJ", async () => {
  const primeira = await empresa.salvar(await convertida());
  const segunda = await empresa.salvar(await convertida());

  expect(segunda.criada).toBe(false);
  expect(segunda.empresa.id).toBe(primeira.empresa.id);
  expect(await contar(CNPJ)).toBe(1);
});

test("atualiza os dados públicos que mudaram", async () => {
  const primeira = await empresa.salvar(await convertida());

  const { empresa: salva } = await empresa.salvar(await convertida(baixada));

  expect(salva.id).toBe(primeira.empresa.id);
  expect(salva.razao_social).toBe(
    "OBRACON COMERCIO DE MATERIAIS DE CONSTRUCAO LTDA",
  );
  expect(salva.situacao_cadastral_id).toBe(8);
  expect(salva.pode_licitar).toBe(false);
  expect(salva.atualizado_em.getTime()).toBeGreaterThan(
    primeira.empresa.atualizado_em.getTime(),
  );
  expect(salva.dados_publicos_em.getTime()).toBeGreaterThan(
    primeira.empresa.dados_publicos_em.getTime(),
  );
});

test("sem mudança nos dados públicos, atualizado_em fica como estava", async () => {
  const primeira = await empresa.salvar(await convertida());
  const { empresa: salva } = await empresa.salvar(await convertida());

  expect(salva.atualizado_em).toEqual(primeira.empresa.atualizado_em);
  // A consulta foi feita de novo, mesmo sem mudança.
  expect(salva.dados_publicos_em.getTime()).toBeGreaterThan(
    primeira.empresa.dados_publicos_em.getTime(),
  );
});

test("não mexe no que a empresa escolheu", async () => {
  await empresa.salvar(await convertida());
  await database.query({
    text: `
      UPDATE empresas
      SET ramos = '{saude}', ufs_de_interesse = '{RJ}', palavras_chave = '{luva}'
      WHERE cnpj = $1;
    `,
    values: [CNPJ],
  });

  const { empresa: salva } = await empresa.salvar(await convertida(baixada));

  expect(salva.ramos).toEqual(["saude"]);
  expect(salva.ufs_de_interesse).toEqual(["RJ"]);
  expect(salva.palavras_chave).toEqual(["luva"]);
});

test("LGPD: nenhuma coluna guarda os sócios", async () => {
  const { empresa: salva } = await empresa.salvar(await convertida());
  const texto = JSON.stringify(salva);

  for (const socio of ativa.qsa) {
    expect(texto).not.toContain(socio.nome_socio);
  }
});

test("buscarPorCnpj acha a empresa salva, e null se não há", async () => {
  const { empresa: salva } = await empresa.salvar(await convertida());

  expect(await empresa.buscarPorCnpj(CNPJ)).toEqual(salva);
  expect(await empresa.buscarPorCnpj(OUTRO_CNPJ)).toBeNull();
});
