import fs from "node:fs";
import database from "infra/database.js";

// Toda tabela guardada por usuario_id + empresa_id tem uma decisão escrita
// para quando o Usuário troca de empresa ou deixa de acompanhar
// (CODING_STANDARDS.md, "Dado da empresa que o Usuário acompanha"): sai em
// `confirmar` e `sair` (models/empresa-do-usuario.js), ou fica, com o
// motivo. Tabela nova sem decisão quebra este teste.

// Apagadas por `confirmar` e `sair`.
const APAGADAS = [
  "credenciais",
  "acoes_na_plataforma",
  "mensagens_na_sessao",
  "pendencias_na_sessao",
  "configuracoes_da_empresa",
  "rascunhos_da_proposta",
  "lances_na_disputa",
  "chaves_mcp",
  "codigos_oauth_mcp",
  "tokens_oauth_mcp",
];

// Ficam, e o motivo.
const FICAM = {
  sessoes_na_plataforma:
    "fica revogada: revogarJa apaga o perfil do navegador no provedor (models/perfis-do-navegador.js)",
  avisos:
    "o painel e o e-mail só mostram os da empresa atual (models/avisos.js)",
  funil:
    "o Funil é de cada empresa e volta quando a pessoa escolhe a empresa de novo",
  documentos_empresa:
    "os documentos são de cada empresa e voltam quando a pessoa escolhe a empresa de novo",
  assinaturas:
    "a assinatura é da empresa e continua se quem assinou sair (infra/migrations/1796500000000_cria-as-assinaturas.js)",
  aceites_dos_termos:
    "o aceite dos Termos é o registro de quem autorizou o mandato e volta quando a pessoa escolhe a empresa de novo (models/termos.js)",
};

async function tabelasDaEmpresa() {
  const resultado = await database.query(`
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public'
      AND column_name IN ('usuario_id', 'empresa_id')
    GROUP BY table_name
    HAVING count(*) = 2
    ORDER BY table_name;
  `);

  return resultado.rows.map(({ table_name }) => table_name);
}

test("toda tabela da empresa tem decisão para a troca de empresa", async () => {
  // Falta a decisão: apague a tabela em `confirmar` e `sair` e ponha em
  // APAGADAS, ou ponha em FICAM com o motivo (e confira o painel e o
  // e-mail).
  const decididas = new Set([...APAGADAS, ...Object.keys(FICAM)]);

  expect(
    (await tabelasDaEmpresa()).filter((tabela) => !decididas.has(tabela)),
  ).toEqual([]);
});

// Dado pessoal ou segredo não fica (CODING_STANDARDS.md): o painel só
// alcança a empresa atual, e a pessoa não teria como apagar. Cada pedaço do
// nome da coluna, separado por "_", é comparado.
const PEDACOS_SENSIVEIS = [
  "cpf",
  "cifrada",
  "senha",
  "token",
  "conta",
  "agencia",
];

async function colunasSensiveis(tabela) {
  const resultado = await database.query({
    text: `
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1;
    `,
    values: [tabela],
  });

  return resultado.rows
    .map(({ column_name }) => column_name)
    .filter((coluna) =>
      coluna.split("_").some((pedaco) => PEDACOS_SENSIVEIS.includes(pedaco)),
    );
}

test("tabela com CPF, conta ou segredo não fica na troca de empresa", async () => {
  // Falhou: apague a tabela em `confirmar` e `sair` e passe para APAGADAS.
  const sensiveis = {};
  for (const tabela of Object.keys(FICAM)) {
    const colunas = await colunasSensiveis(tabela);
    if (colunas.length > 0) sensiveis[tabela] = colunas;
  }

  expect(sensiveis).toEqual({});
  // A regra pega o que deve: a credencial, que sai.
  expect(await colunasSensiveis("credenciais")).toEqual(["cifrada"]);
});

test("as apagadas aparecem na troca de empresa, e as listas não têm sobra", async () => {
  const codigo = fs.readFileSync("models/empresa-do-usuario.js", "utf8");

  expect(
    APAGADAS.filter(
      (tabela) =>
        !codigo.includes(`"${tabela}"`) && !codigo.includes(`FROM ${tabela}`),
    ),
  ).toEqual([]);
  expect(codigo).toContain("revogarJa");

  const existentes = await tabelasDaEmpresa();
  expect(
    [...APAGADAS, ...Object.keys(FICAM)].filter(
      (tabela) => !existentes.includes(tabela),
    ),
  ).toEqual([]);
});
