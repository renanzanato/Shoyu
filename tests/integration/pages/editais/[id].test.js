import { execSync } from "node:child_process";
import database from "infra/database.js";
import arquivo from "models/arquivo.js";
import edital from "models/edital.js";
import item from "models/item.js";

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";
import arquivosDaDispensa from "tests/fixtures/pncp/arquivos-46634044000174-2024-166.json";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(limpar);

const PREFIXO = "teste-pagina-edital-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Salva o edital real da dispensa, com itens e arquivos, e devolve o id.
async function salvarEdital(nome, campos = {}) {
  const numero = PREFIXO + nome;

  await edital.salvar({
    ...editalDaDispensa,
    numeroControlePNCP: numero,
    ...campos,
  });
  await item.substituirDoEdital(numero, itensDaDispensa);
  await arquivo.substituirDoEdital(numero, arquivosDaDispensa);

  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [numero],
  });

  return resultado.rows[0].id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function abrir(id) {
  const resposta = await fetch(`http://localhost:3000/editais/${id}`);

  // O React separa textos vizinhos com <!-- -->; sem eles o HTML fica
  // parecido com o que a pessoa lê.
  const html = (await resposta.text()).replace(/<!-- -->/g, "");

  return { status: resposta.status, html };
}

test("mostra o edital completo", async () => {
  const id = await salvarEdital("aberto", {
    dataEncerramentoProposta: daquiADias(10),
  });

  const { status, html } = await abrir(id);

  expect(status).toBe(200);
  expect(html).toContain(
    "SERVICO DE LOCACAO DE BANHEIROS QUIMICOS PARA REALIZACAO DE EVENTOS-SECULT",
  );
  expect(html).toContain(editalDaDispensa.orgaoEntidade.razaoSocial);
  expect(html).toContain(
    `${editalDaDispensa.unidadeOrgao.municipioNome}/${editalDaDispensa.unidadeOrgao.ufSigla}`,
  );
  expect(html).toContain(editalDaDispensa.modalidadeNome);
  expect(html).toContain("(horário de Brasília)");
  expect(html).not.toContain("Proposta encerrada");

  // Itens: descrição, quantidade e valor.
  expect(html).toContain(itensDaDispensa[0].descricao);
  expect(html).toContain("Quantidade");

  // Documentos, com o link de cada um.
  for (const documento of arquivosDaDispensa) {
    expect(html).toContain(documento.titulo);
  }

  expect(html).toContain("Ver no PNCP / site do órgão");
});

test("o botão leva ao original", async () => {
  const id = await salvarEdital("link");
  const encontrado = await edital.buscarPorId(id);

  const { html } = await abrir(id);

  expect(encontrado.link_original).toEqual(expect.any(String));
  expect(html).toContain(
    `href="${encontrado.link_original.replace(/&/g, "&amp;")}"`,
  );
});

test("edital com prazo vencido avisa que a proposta foi encerrada", async () => {
  const id = await salvarEdital("encerrado", {
    dataEncerramentoProposta: daquiADias(-1),
  });

  const { status, html } = await abrir(id);

  expect(status).toBe(200);
  expect(html).toContain("Proposta encerrada");
});

test("valor não informado", async () => {
  const id = await salvarEdital("sem-valor", { valorTotalEstimado: null });

  const { html } = await abrir(id);

  expect(html).toContain("não informado");
});

test.each([["00000000-0000-0000-0000-000000000000"], ["nao-e-um-id"]])(
  "edital inexistente (%p): 404 amigável",
  async (id) => {
    const { status, html } = await abrir(id);

    expect(status).toBe(404);
    expect(html).toContain("Não achamos esta página");
    expect(html).toContain('href="/"');
  },
);

test("funciona no celular: tem a meta viewport", async () => {
  const id = await salvarEdital("celular");

  const { html } = await abrir(id);

  expect(html).toMatch(
    /<meta name="viewport" content="width=device-width, initial-scale=1"[^>]*>/,
  );
});
