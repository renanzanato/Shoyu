const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const arquivo = require("../../../../models/arquivo.js");
const filtro = require("../../../../models/filtro.js");
const casos = require("../../../fixtures/qualidade-do-feed/casos-2026-11-20.json");

// Os casos reproduzíveis da issue #2 (docs/qualidade-do-feed/README.md),
// com o JSON cru do PNCP baixado em 20/11/2026
// (tests/fixtures/qualidade-do-feed/pncp-2026-11-20/, baixar-do-pncp.mjs):
// a compra, os itens e os arquivos, como o PNCP devolveu.
//
// - Falsos abertos de prazo curto e homologados com o item ainda "Em
//   andamento": o prazo está no futuro, mas não recebem proposta nova. Não
//   podem aparecer como oportunidade aberta.
// - Abertos de verdade: os controles. Têm de continuar no feed, para pegar
//   exclusão indevida.
// - Não confirmados de propósito (prazo implausível): o Shoyu não garante
//   que estão abertos e não os mostra.
//
// As datas andam junto com o relógio: cada edital entra como se fosse o
// momento em que foi baixado.

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 60000);

afterAll(limpar);

const PASTA = path.join(
  __dirname,
  "../../../fixtures/qualidade-do-feed/pncp-2026-11-20",
);
const PREFIXO = "teste-fixtures-2026-11-20-";
// Palavra que só existe nos editais deste teste.
const MARCA = "zzmarcafixtures20261120";

function cru(numero) {
  return JSON.parse(
    fs.readFileSync(
      path.join(PASTA, `${numero.replace("/", "-")}.json`),
      "utf8",
    ),
  );
}

// "2026-11-25T08:59:00" (Brasília) deslocado para o relógio de agora, no
// mesmo formato.
function deslocador(baixadoEm) {
  const deslocamento = Date.now() - new Date(baixadoEm).getTime();

  return (dataDeBrasilia) => {
    if (!dataDeBrasilia) return dataDeBrasilia;

    const momento = new Date(
      new Date(`${dataDeBrasilia}-03:00`).getTime() + deslocamento,
    );

    return new Date(momento.getTime() - 3 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 19);
  };
}

async function criarEditais() {
  for (const numero of Object.keys(casos)) {
    const { baixado_em: baixadoEm, compra, itens, arquivos } = cru(numero);
    const deslocar = deslocador(baixadoEm);
    const pncp = compra.corpo;
    const nosso = PREFIXO + numero;

    await edital.salvar({
      ...pncp,
      numeroControlePNCP: nosso,
      objetoCompra: `${pncp.objetoCompra} ${MARCA}`,
      dataAberturaProposta: deslocar(pncp.dataAberturaProposta),
      dataEncerramentoProposta: deslocar(pncp.dataEncerramentoProposta),
      dataAtualizacaoGlobal: deslocar(pncp.dataAtualizacaoGlobal),
      dataAtualizacao: deslocar(pncp.dataAtualizacao),
      dataPublicacaoPncp: deslocar(pncp.dataPublicacaoPncp),
      dataInclusao: deslocar(pncp.dataInclusao),
    });
    await item.substituirDoEdital(nosso, itens.corpo);
    await arquivo.substituirDoEdital(
      nosso,
      arquivos.corpo.map((dados) => ({
        ...dados,
        dataPublicacaoPncp: deslocar(dados.dataPublicacaoPncp),
      })),
    );
  }
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

function doGrupo(grupo) {
  return Object.entries(casos)
    .filter(([, caso]) => caso.grupo === grupo)
    .map(([numero]) => numero)
    .sort();
}

async function buscarTodos() {
  const resultado = await filtro.buscar(filtro.validar({ palavra: MARCA }), {
    pagina: 1,
    porPagina: 100,
  });

  return Object.fromEntries(
    resultado.editais.map((encontrado) => [
      encontrado.numero_controle_pncp.replace(PREFIXO, ""),
      encontrado,
    ]),
  );
}

test("cada fixture é o JSON cru do PNCP, baixado em 20/11/2026", () => {
  for (const numero of Object.keys(casos)) {
    const { numero_controle_pncp: doArquivo, baixado_em, compra } = cru(numero);

    expect(doArquivo).toBe(numero);
    expect(baixado_em.startsWith("2026-11-20")).toBe(true);
    expect(compra.status).toBe(200);
    expect(compra.corpo.numeroControlePNCP).toBe(numero);
  }
});

test.each([
  ...doGrupo("falso_aberto_prazo_curto"),
  ...doGrupo("homologado_item_em_andamento"),
])("%s não aparece como oportunidade aberta", async (numero) => {
  const porNumero = await buscarTodos();

  expect(porNumero[numero]).toBeUndefined();
});

test.each(doGrupo("aberto_de_verdade"))(
  "%s (controle) continua no feed, aberto",
  async (numero) => {
    const porNumero = await buscarTodos();

    expect(porNumero[numero]).toBeDefined();
    expect([null, "aberto"]).toContain(
      porNumero[numero].elegibilidade?.status ?? null,
    );
  },
);

test.each(
  doGrupo("nao_confirmado").filter((numero) =>
    casos[numero].motivo.startsWith("prazo implausível"),
  ),
)("%s (prazo implausível) não aparece como aberto", async (numero) => {
  const porNumero = await buscarTodos();

  expect(porNumero[numero]).toBeUndefined();
});

// Classe D (README): Compras.gov.br sem integração (#5). Pelas regras do PNCP
// o edital continua na busca, mas a tela avisa que a fase na origem não foi
// confirmada.
test("05469845000144-1-000013/2026 (classe D): no feed com fase na origem não confirmada", async () => {
  const numero = "05469845000144-1-000013/2026";
  const porNumero = await buscarTodos();
  const encontrado = porNumero[numero];

  expect(encontrado).toBeDefined();
  expect(encontrado.elegibilidade?.origem).toMatchObject({
    estado: "nao_confirmado",
    motivo: "sem_integracao",
    descricao: expect.stringMatching(/não confirmada.*Compras\.gov\.br/i),
  });
});
