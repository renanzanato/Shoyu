const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const envio = require("../../../../models/envio.js");
const filtro = require("../../../../models/filtro.js");
const item = require("../../../../models/item.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-filtro-empresa-";
const TELEFONES = ["+5500000000201", "+5500000000202"];

// Ramos e palavras que só existem nos editais deste teste: assim os editais
// de verdade do banco de desenvolvimento nunca são compatíveis com as
// empresas daqui. O banco não confere o id do ramo.
const SAUDE = "zzsaude";
const TI = "zzti";
const OUTRO = "zzoutro";
const SERINGA = "zzseringa";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

const EDITAIS = [
  { nome: "saude-sp-2d", objeto: "LUVAS", prazo: 2, uf: "SP", ramos: [SAUDE] },
  { nome: "saude-rj-5d", objeto: "LUVAS", prazo: 5, uf: "RJ", ramos: [SAUDE] },
  {
    nome: "saude-sp-sem-prazo",
    objeto: "CREDENCIAMENTO",
    prazo: null,
    uf: "SP",
    ramos: [SAUDE],
  },
  {
    nome: "saude-sp-encerrado",
    objeto: "LUVAS",
    prazo: -1,
    uf: "SP",
    ramos: [SAUDE],
  },
  { nome: "ti-sp-3d", objeto: "NOTEBOOKS", prazo: 3, uf: "SP", ramos: [TI] },
  {
    nome: "seringa-sp-7d",
    objeto: `SERINGAS DESCARTÁVEIS ${SERINGA}`,
    prazo: 7,
    uf: "SP",
    ramos: [OUTRO],
  },
  {
    nome: "seringa-sp-encerrado",
    objeto: `SERINGAS DESCARTÁVEIS ${SERINGA}`,
    prazo: -2,
    uf: "SP",
    ramos: [OUTRO],
  },
  {
    nome: "outro-sp-1d",
    objeto: "CADEIRAS",
    prazo: 1,
    uf: "SP",
    ramos: [OUTRO],
  },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    await edital.salvar({
      numeroControlePNCP: PREFIXO + dados.nome,
      objetoCompra: dados.objeto,
      dataEncerramentoProposta:
        dados.prazo === null ? null : daquiADias(dados.prazo),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: { ufSigla: dados.uf, municipioNome: "Município de teste" },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + dados.nome, dados.ramos],
    });
  }

  await item.substituirDoEdital(PREFIXO + "seringa-sp-7d", [
    { numeroItem: 1, descricao: `Seringa descartável 10ml ${SERINGA}` },
    { numeroItem: 2, descricao: "Algodão hidrófilo" },
  ]);
}

// Apagar o contato apaga junto os envios dele.
async function apagarContatos() {
  await database.query({
    text: "DELETE FROM contatos WHERE telefone = ANY($1);",
    values: [TELEFONES],
  });
}

afterEach(apagarContatos);

async function limpar() {
  await apagarContatos();
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

function empresa({ ramos = [], ufs = [], palavras = [] }) {
  return { ramos, ufs_de_interesse: ufs, palavras_chave: palavras };
}

// Nomes (sem o prefixo) dos editais compatíveis, na ordem em que vieram.
async function nomes(dadosDaEmpresa, opcoes) {
  const resultado = await filtro.buscarParaEmpresa(
    empresa(dadosDaEmpresa),
    opcoes,
  );

  return resultado.editais.map((encontrado) =>
    encontrado.numero_controle_pncp.replace(PREFIXO, ""),
  );
}

async function criarContato(telefone) {
  const resultado = await database.query({
    text: `
      INSERT INTO contatos (telefone, consentimento_em)
      VALUES ($1, now())
      RETURNING id;
    `,
    values: [telefone],
  });

  return resultado.rows[0].id;
}

async function idDoEdital(nome) {
  const resultado = await database.query({
    text: "SELECT id FROM editais WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + nome],
  });

  return resultado.rows[0].id;
}

describe("ramo e UF", () => {
  test("só os abertos do ramo, nas UFs de interesse, do prazo mais próximo para o mais distante", async () => {
    expect(await nomes({ ramos: [SAUDE], ufs: ["SP"] })).toEqual([
      "saude-sp-2d",
      "saude-sp-sem-prazo",
    ]);
  });

  test("sem UF de interesse vale o Brasil todo", async () => {
    expect(await nomes({ ramos: [SAUDE] })).toEqual([
      "saude-sp-2d",
      "saude-rj-5d",
      "saude-sp-sem-prazo",
    ]);
  });

  test("mais de uma UF", async () => {
    expect(await nomes({ ramos: [SAUDE], ufs: ["RJ", "MG"] })).toEqual([
      "saude-rj-5d",
    ]);
  });

  test("basta um dos ramos da empresa", async () => {
    expect(await nomes({ ramos: [SAUDE, TI], ufs: ["SP"] })).toEqual([
      "saude-sp-2d",
      "ti-sp-3d",
      "saude-sp-sem-prazo",
    ]);
  });

  test("UF sem edital do ramo: nada", async () => {
    expect(await nomes({ ramos: [SAUDE], ufs: ["AM"] })).toEqual([]);
  });
});

describe("palavras-chave próprias", () => {
  test("acham edital fora dos ramos da empresa", async () => {
    expect(await nomes({ palavras: [SERINGA], ufs: ["SP"] })).toEqual([
      "seringa-sp-7d",
    ]);
  });

  test("somam com os ramos, na mesma ordem de prazo", async () => {
    expect(
      await nomes({ ramos: [SAUDE], palavras: [SERINGA], ufs: ["SP", "RJ"] }),
    ).toEqual([
      "saude-sp-2d",
      "saude-rj-5d",
      "seringa-sp-7d",
      "saude-sp-sem-prazo",
    ]);
  });

  test("funcionam como o filtro palavra: todas as palavras, sem ligar para acento e plural", async () => {
    expect(await nomes({ palavras: [`${SERINGA} descartavel`] })).toEqual([
      "seringa-sp-7d",
    ]);
    expect(await nomes({ palavras: [`${SERINGA} agulha`] })).toEqual([]);
  });

  test("palavra em branco é ignorada", async () => {
    expect(await nomes({ palavras: ["", "  "] })).toEqual([]);
  });

  test("trazem os itens que bateram com a palavra", async () => {
    const resultado = await filtro.buscarParaEmpresa(
      empresa({ palavras: [SERINGA] }),
    );

    expect(resultado.total).toBe(1);
    expect(resultado.editais[0]).toMatchObject({
      numero_controle_pncp: PREFIXO + "seringa-sp-7d",
      objeto_compra: `SERINGAS DESCARTÁVEIS ${SERINGA}`,
      unidade_uf_sigla: "SP",
      link_pncp: expect.stringContaining("46374500000194"),
      total_itens_encontrados: 1,
      itens_encontrados: [
        expect.objectContaining({
          descricao: `Seringa descartável 10ml ${SERINGA}`,
        }),
      ],
    });
  });
});

describe("empresa sem ramo e sem palavra-chave", () => {
  test("não recebe nada, em vez de receber tudo", async () => {
    await expect(
      filtro.buscarParaEmpresa(empresa({ ufs: ["SP"] })),
    ).resolves.toEqual({ total: 0, editais: [] });
  });
});

describe("o que o contato já recebeu", () => {
  test("não aparece de novo para ele, mas aparece para outro contato", async () => {
    const contato = await criarContato(TELEFONES[0]);
    const outroContato = await criarContato(TELEFONES[1]);

    await envio.registrar(contato, [
      await idDoEdital("saude-sp-2d"),
      await idDoEdital("saude-sp-sem-prazo"),
    ]);

    const daEmpresa = { ramos: [SAUDE], ufs: ["SP"] };

    expect(await nomes(daEmpresa, { contatoId: contato })).toEqual([]);
    expect(await nomes(daEmpresa, { contatoId: outroContato })).toEqual([
      "saude-sp-2d",
      "saude-sp-sem-prazo",
    ]);

    const resultado = await filtro.buscarParaEmpresa(empresa(daEmpresa), {
      contatoId: contato,
    });

    expect(resultado.total).toBe(0);
  });

  test("registrar o mesmo envio de novo não dá erro nem duplica", async () => {
    const contato = await criarContato(TELEFONES[0]);
    const id = await idDoEdital("ti-sp-3d");

    await envio.registrar(contato, [id]);
    await envio.registrar(contato, [id, id]);

    const resultado = await database.query({
      text: "SELECT count(*)::int AS total FROM envios WHERE contato_id = $1;",
      values: [contato],
    });

    expect(resultado.rows[0].total).toBe(1);
    expect(
      await nomes({ ramos: [TI], ufs: ["SP"] }, { contatoId: contato }),
    ).toEqual([]);
  });
});

describe("paginação", () => {
  test("página e tamanho da página, com o total de todos", async () => {
    const daEmpresa = empresa({ ramos: [SAUDE] });

    const primeira = await filtro.buscarParaEmpresa(daEmpresa, {
      porPagina: 2,
    });
    const segunda = await filtro.buscarParaEmpresa(daEmpresa, {
      pagina: 2,
      porPagina: 2,
    });

    expect(primeira.total).toBe(3);
    expect(primeira.editais).toHaveLength(2);
    expect(segunda.editais.map((e) => e.numero_controle_pncp)).toEqual([
      PREFIXO + "saude-sp-sem-prazo",
    ]);
  });
});
