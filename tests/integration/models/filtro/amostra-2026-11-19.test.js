const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const arquivo = require("../../../../models/arquivo.js");
const filtro = require("../../../../models/filtro.js");
const amostra = require("../../../fixtures/qualidade-do-feed/amostra-2026-11-19.json");

// Os 30 editais da amostra de 19/11/2026 (docs/qualidade-do-feed/README.md),
// com os dados do PNCP daquele dia: situação, datas, itens e documentos.
// Todos tinham o prazo de proposta no futuro e apareciam no feed. Os das
// classes A, B e C não estavam abertos e não podem aparecer. Os da E e F
// estavam abertos (o F com o prazo do PNCP diferente da origem). O da D não
// foi confirmado (aviso de suspensão no PNCP, origem atrás de hCaptcha): não
// conta como aberto, e o README o lista em "Não confirmados".
//
// As datas andam junto com o relógio: o teste roda como se fosse 19/11/2026
// às 18:00 (Brasília), a hora da verificação.

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 60000);

afterAll(limpar);

const PREFIXO = "teste-amostra-2026-11-19-";
// Palavra que só existe nos editais deste teste.
const MARCA = "zzmarcaamostra20261119";
const VERIFICADO_EM = new Date("2026-11-19T18:00:00-03:00");
const DESLOCAMENTO = Date.now() - VERIFICADO_EM.getTime();

// "2026-11-25T08:59:00" (Brasília) deslocado para o relógio de agora, no
// mesmo formato.
function deslocar(dataDeBrasilia) {
  if (!dataDeBrasilia) return dataDeBrasilia;

  const momento = new Date(
    new Date(`${dataDeBrasilia}-03:00`).getTime() + DESLOCAMENTO,
  );

  return new Date(momento.getTime() - 3 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19);
}

async function criarEditais() {
  for (const [numero, caso] of Object.entries(amostra)) {
    const { pncp } = caso;
    const nosso = PREFIXO + numero;

    await edital.salvar({
      ...pncp,
      numeroControlePNCP: nosso,
      objetoCompra: `${pncp.objetoCompra} ${MARCA}`,
      dataAberturaProposta: deslocar(pncp.dataAberturaProposta),
      dataEncerramentoProposta: deslocar(pncp.dataEncerramentoProposta),
      dataAtualizacaoGlobal: deslocar(pncp.dataAtualizacaoGlobal),
      dataAtualizacao: deslocar(pncp.dataAtualizacao),
    });
    await item.substituirDoEdital(nosso, caso.itens);
    await arquivo.substituirDoEdital(
      nosso,
      caso.arquivos.map((dados) => ({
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

function daClasse(...classes) {
  return Object.entries(amostra)
    .filter(([, caso]) => classes.includes(caso.classe))
    .map(([numero]) => numero)
    .sort();
}

async function buscarTodos() {
  const resultado = await filtro.buscar(filtro.validar({ palavra: MARCA }), {
    pagina: 1,
    porPagina: 100,
  });

  return {
    total: resultado.total,
    porNumero: Object.fromEntries(
      resultado.editais.map((encontrado) => [
        encontrado.numero_controle_pncp.replace(PREFIXO, ""),
        encontrado,
      ]),
    ),
  };
}

test("a amostra tem os 30 casos, com as classes do README", () => {
  expect(Object.keys(amostra)).toHaveLength(30);
  expect(daClasse("A")).toHaveLength(3);
  expect(daClasse("B")).toHaveLength(5);
  expect(daClasse("C")).toHaveLength(7);
});

test.each(daClasse("A", "B", "C"))(
  "%s não estava aberto e não aparece no feed",
  async (numero) => {
    const { porNumero } = await buscarTodos();

    expect(porNumero[numero]).toBeUndefined();
  },
);

test("os abertos confirmados (classes E e F) aparecem, todos", async () => {
  const { porNumero } = await buscarTodos();

  for (const numero of daClasse("E", "F")) {
    expect(porNumero[numero]).toBeDefined();
  }
});

test("nenhum dos abertos confirmados vem marcado como fechado ou não confirmado", async () => {
  const { porNumero } = await buscarTodos();

  for (const numero of daClasse("E", "F")) {
    expect([null, "aberto"]).toContain(
      porNumero[numero].elegibilidade?.status ?? null,
    );
  }
});

// Classe D: não confirmado (README, "Não confirmados"). O feed ainda o
// mostra: tirar do feed o que não foi confirmado é da issue #5. O teste
// registra a lacuna para ela não passar despercebida; quando a #5 tirar o
// D do feed, este teste muda junto com o README.
test("classe D (não confirmado): lacuna registrada, o feed ainda a mostra, e só ela além de E e F", async () => {
  const { total, porNumero } = await buscarTodos();

  expect(daClasse("D")).toEqual(["05469845000144-1-000013/2026"]);
  expect(Object.keys(porNumero).sort()).toEqual(daClasse("D", "E", "F"));
  expect(total).toBe(15);
});
