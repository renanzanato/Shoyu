const database = require("../../../../infra/database.js");
const { semear } = require("../../../semear-edital.js");
const edital = require("../../../../models/edital.js");
const oportunidade = require("../../../../models/oportunidade.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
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
    const itens =
      dados.nome === "seringa-sp-7d"
        ? [
            { numeroItem: 1, descricao: `Seringa descartável 10ml ${SERINGA}` },
            { numeroItem: 2, descricao: "Algodão hidrófilo" },
          ]
        : undefined;

    await semear(
      {
        numeroControlePNCP: PREFIXO + dados.nome,
        objetoCompra: dados.objeto,
        dataEncerramentoProposta:
          dados.prazo === null ? null : daquiADias(dados.prazo),
        dataAtualizacaoGlobal: "2026-09-30T10:39:54",
        anoCompra: 2026,
        sequencialCompra: 1,
        orgaoEntidade: {
          cnpj: "46374500000194",
          razaoSocial: "ÓRGÃO DE TESTE",
        },
        unidadeOrgao: {
          ufSigla: dados.uf,
          municipioNome: "Município de teste",
        },
      },
      { ramos: dados.ramos, itens },
    );
  }
}

// O que foi mandado ao contato (tabela envios), que o filtro deixa de fora.
async function registrarEnvio(contatoId, editalIds) {
  await database.query({
    text: `
      INSERT INTO envios (contato_id, edital_id)
      SELECT $1, edital_id FROM unnest($2::uuid[]) AS edital_id;
    `,
    values: [contatoId, editalIds],
  });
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
  const resultado = await oportunidade.listar(empresa(dadosDaEmpresa), {
    porPagina: 50,
    ...opcoes,
  });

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
  test("só os abertos do ramo, nas UFs de interesse, do maior Encaixe", async () => {
    expect(await nomes({ ramos: [SAUDE], ufs: ["SP"] })).toEqual([
      "saude-sp-sem-prazo",
      "saude-sp-2d",
    ]);
  });

  test("sem UF de interesse vale o Brasil todo", async () => {
    expect(await nomes({ ramos: [SAUDE] })).toEqual([
      "saude-sp-sem-prazo",
      "saude-sp-2d",
      "saude-rj-5d",
    ]);
  });

  test("mais de uma UF", async () => {
    expect(await nomes({ ramos: [SAUDE], ufs: ["RJ", "MG"] })).toEqual([
      "saude-rj-5d",
    ]);
  });

  test("basta um dos ramos da empresa", async () => {
    expect(await nomes({ ramos: [SAUDE, TI], ufs: ["SP"] })).toEqual([
      "saude-sp-sem-prazo",
      "saude-sp-2d",
      "ti-sp-3d",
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

  test("somam com os ramos, do maior Encaixe", async () => {
    expect(
      await nomes({ ramos: [SAUDE], palavras: [SERINGA], ufs: ["SP", "RJ"] }),
    ).toEqual([
      "saude-sp-sem-prazo",
      "saude-sp-2d",
      "saude-rj-5d",
      "seringa-sp-7d",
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
    const resultado = await oportunidade.listar(
      empresa({ palavras: [SERINGA] }),
      { porPagina: 50 },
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
      oportunidade.listar(empresa({ ufs: ["SP"] })),
    ).resolves.toMatchObject({ total: 0, editais: [] });
  });
});

describe("o que o contato já recebeu", () => {
  test("não aparece de novo para ele, mas aparece para outro contato", async () => {
    const contato = await criarContato(TELEFONES[0]);
    const outroContato = await criarContato(TELEFONES[1]);

    await registrarEnvio(contato, [
      await idDoEdital("saude-sp-2d"),
      await idDoEdital("saude-sp-sem-prazo"),
    ]);

    const daEmpresa = { ramos: [SAUDE], ufs: ["SP"] };

    expect(await nomes(daEmpresa, { contatoId: contato })).toEqual([]);
    expect(await nomes(daEmpresa, { contatoId: outroContato })).toEqual([
      "saude-sp-sem-prazo",
      "saude-sp-2d",
    ]);

    const resultado = await oportunidade.listar(empresa(daEmpresa), {
      contatoId: contato,
      porPagina: 50,
    });

    expect(resultado.total).toBe(0);
  });
});

describe("paginação", () => {
  test("página e tamanho da página, com o total de todos", async () => {
    const daEmpresa = empresa({ ramos: [SAUDE] });

    const primeira = await oportunidade.listar(daEmpresa, {
      porPagina: 2,
    });
    const segunda = await oportunidade.listar(daEmpresa, {
      pagina: 2,
      porPagina: 2,
    });

    expect(primeira.total).toBe(3);
    expect(primeira.editais).toHaveLength(2);
    expect(segunda.editais.map((e) => e.numero_controle_pncp)).toEqual([
      PREFIXO + "saude-rj-5d",
    ]);
  });
});
