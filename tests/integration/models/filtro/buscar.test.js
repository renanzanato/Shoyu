const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/filtro.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-filtro-buscar-";

// Palavra que só existe nos editais deste teste. Toda busca leva ela junto,
// para os editais de verdade do banco de desenvolvimento não entrarem no
// resultado.
const MARCA = "zzmarcabuscar";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Os editais do teste, na ordem em que a busca deve devolvê-los (prazo mais
// próximo primeiro, sem prazo por último). O "encerrado" nunca deve aparecer.
const EDITAIS = [
  {
    nome: "a",
    objeto: "LUVAS DE PROCEDIMENTO",
    prazoEmDias: 2,
    uf: "SP",
    ibge: "3550308",
    valor: 1000,
    modalidade: 6,
    esfera: "M",
    ramos: ["saude"],
  },
  {
    nome: "c",
    objeto: "SERVIÇOS DIVERSOS",
    prazoEmDias: 5,
    uf: "RJ",
    ibge: "3304557",
    valor: null,
    modalidade: 6,
    esfera: "F",
    ramos: ["nao_classificado"],
  },
  {
    nome: "b",
    objeto: "NOTEBOOKS E CADEIRAS",
    prazoEmDias: 10,
    uf: "SP",
    ibge: "3509502",
    valor: 50000,
    modalidade: 8,
    esfera: "E",
    ramos: ["ti", "escritorio"],
  },
  {
    nome: "d",
    objeto: "CREDENCIAMENTO DE CLÍNICAS",
    prazoEmDias: null,
    uf: "MG",
    ibge: "3106200",
    valor: 200,
    modalidade: 12,
    esfera: "M",
    ramos: ["saude"],
  },
  {
    nome: "encerrado",
    objeto: "LUVAS DE PROCEDIMENTO",
    prazoEmDias: -1,
    uf: "SP",
    ibge: "3550308",
    valor: 1000,
    modalidade: 6,
    esfera: "M",
    ramos: ["saude"],
  },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    await edital.salvar({
      numeroControlePNCP: PREFIXO + dados.nome,
      objetoCompra: `${dados.objeto} ${MARCA}`,
      dataEncerramentoProposta:
        dados.prazoEmDias === null ? null : daquiADias(dados.prazoEmDias),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      valorTotalEstimado: dados.valor,
      modalidadeId: dados.modalidade,
      modalidadeNome: `Modalidade ${dados.modalidade}`,
      orgaoEntidade: { esferaId: dados.esfera, razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: {
        ufSigla: dados.uf,
        codigoIbge: dados.ibge,
        municipioNome: "Município de teste",
      },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [PREFIXO + dados.nome, dados.ramos],
    });
  }
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function buscar(entrada = {}, paginacao) {
  const filtros = filtro.validar({
    ...entrada,
    palavra: `${entrada.palavra ?? ""} ${MARCA}`,
  });

  return filtro.buscar(filtros, paginacao);
}

// Nomes (sem o prefixo) dos editais encontrados, na ordem em que vieram.
async function nomes(entrada, paginacao) {
  const resultado = await buscar(entrada, paginacao);

  return resultado.editais.map((encontrado) =>
    encontrado.numero_controle_pncp.replace(PREFIXO, ""),
  );
}

describe("sem filtro", () => {
  test("mostra só os abertos, do prazo mais próximo para o mais distante, sem prazo por último", async () => {
    expect(await nomes()).toEqual(["a", "c", "b", "d"]);
  });

  test("devolve o resumo de cada edital", async () => {
    const resultado = await buscar();

    expect(resultado.total).toBe(4);
    expect(resultado.editais[0]).toEqual({
      id: expect.any(String),
      numero_controle_pncp: PREFIXO + "a",
      objeto_compra: `LUVAS DE PROCEDIMENTO ${MARCA}`,
      modalidade_id: 6,
      modalidade_nome: "Modalidade 6",
      orgao_razao_social: "ÓRGÃO DE TESTE",
      orgao_esfera_id: "M",
      unidade_uf_sigla: "SP",
      unidade_municipio_nome: "Município de teste",
      unidade_codigo_ibge: "3550308",
      valor_total_estimado: 1000,
      data_encerramento_proposta: expect.any(Date),
      ramos: ["saude"],
      // Sem CNPJ, ano e sequencial não há como montar o link do PNCP.
      link_original: null,
      link_pncp: null,
      arquivo_principal: null,
      detalhes_coletados_em: null,
      itens_encontrados: [],
      total_itens_encontrados: 0,
      // Nada no PNCP impede uma proposta nova (models/elegibilidade.js).
      elegibilidade: null,
    });
    expect(resultado.editais[1].valor_total_estimado).toBeNull();
    expect(resultado.editais[3].data_encerramento_proposta).toBeNull();
  });
});

describe("cada filtro", () => {
  test("palavra", async () => {
    expect(await nomes({ palavra: "luva" })).toEqual(["a"]);
    expect(await nomes({ palavra: "notebook" })).toEqual(["b"]);
    expect(await nomes({ palavra: "trator" })).toEqual([]);
  });

  test("uf", async () => {
    expect(await nomes({ uf: "SP" })).toEqual(["a", "b"]);
    expect(await nomes({ uf: "rj" })).toEqual(["c"]);
    expect(await nomes({ uf: "AM" })).toEqual([]);
  });

  test("codigo_ibge", async () => {
    expect(await nomes({ codigo_ibge: "3509502" })).toEqual(["b"]);
  });

  test("valor_min: inclui os sem valor informado, a não ser que o usuário peça para esconder", async () => {
    expect(await nomes({ valor_min: "500" })).toEqual(["a", "c", "b"]);
    expect(
      await nomes({ valor_min: "500", incluir_sem_valor: "false" }),
    ).toEqual(["a", "b"]);
  });

  test("valor_max", async () => {
    expect(await nomes({ valor_max: "1000" })).toEqual(["a", "c", "d"]);
    expect(
      await nomes({ valor_max: "1000", incluir_sem_valor: "false" }),
    ).toEqual(["a", "d"]);
  });

  test("valor_min e valor_max juntos, com os limites incluídos", async () => {
    expect(
      await nomes({
        valor_min: "1000",
        valor_max: "50000",
        incluir_sem_valor: "false",
      }),
    ).toEqual(["a", "b"]);
    expect(
      await nomes({
        valor_min: "1001",
        valor_max: "49999",
        incluir_sem_valor: "false",
      }),
    ).toEqual([]);
  });

  test("incluir_sem_valor=false sozinho esconde os sem valor informado", async () => {
    expect(await nomes({ incluir_sem_valor: "false" })).toEqual([
      "a",
      "b",
      "d",
    ]);
    expect(await nomes({ incluir_sem_valor: "true" })).toEqual([
      "a",
      "c",
      "b",
      "d",
    ]);
  });

  test("prazo_dias: só os que fecham nos próximos dias; edital sem prazo fica de fora", async () => {
    expect(await nomes({ prazo_dias: "1" })).toEqual([]);
    expect(await nomes({ prazo_dias: "3" })).toEqual(["a"]);
    expect(await nomes({ prazo_dias: "7" })).toEqual(["a", "c"]);
    expect(await nomes({ prazo_dias: "365" })).toEqual(["a", "c", "b"]);
  });

  test("modalidade", async () => {
    expect(await nomes({ modalidade: "6" })).toEqual(["a", "c"]);
    expect(await nomes({ modalidade: "12" })).toEqual(["d"]);
  });

  test("esfera", async () => {
    expect(await nomes({ esfera: "M" })).toEqual(["a", "d"]);
    expect(await nomes({ esfera: "f" })).toEqual(["c"]);
  });

  test("ramo", async () => {
    expect(await nomes({ ramo: "saude" })).toEqual(["a", "d"]);
    // Edital com mais de um ramo aparece em cada um deles.
    expect(await nomes({ ramo: "ti" })).toEqual(["b"]);
    expect(await nomes({ ramo: "escritorio" })).toEqual(["b"]);
    expect(await nomes({ ramo: "nao_classificado" })).toEqual(["c"]);
    expect(await nomes({ ramo: "obras" })).toEqual([]);
  });
});

describe("filtros combinados", () => {
  test("todos precisam valer ao mesmo tempo", async () => {
    expect(await nomes({ uf: "SP", ramo: "saude" })).toEqual(["a"]);
    expect(await nomes({ uf: "SP", modalidade: "8" })).toEqual(["b"]);
    expect(await nomes({ esfera: "M", prazo_dias: "30" })).toEqual(["a"]);
    expect(await nomes({ ramo: "saude", valor_max: "500" })).toEqual(["d"]);
    expect(await nomes({ uf: "SP", ramo: "nao_classificado" })).toEqual([]);
  });

  test("valor com outros filtros continua incluindo os sem valor informado", async () => {
    expect(await nomes({ modalidade: "6", valor_min: "5000" })).toEqual(["c"]);
    expect(
      await nomes({
        modalidade: "6",
        valor_min: "5000",
        incluir_sem_valor: "false",
      }),
    ).toEqual([]);
  });

  test("todos os filtros de uma vez", async () => {
    expect(
      await nomes({
        palavra: "luvas",
        uf: "SP",
        codigo_ibge: "3550308",
        valor_min: "500",
        valor_max: "1500",
        incluir_sem_valor: "false",
        prazo_dias: "7",
        modalidade: "6",
        esfera: "M",
        ramo: "saude",
      }),
    ).toEqual(["a"]);
  });
});

describe("paginação", () => {
  test("devolve a página pedida e o total de todas", async () => {
    const paginacao = { porPagina: 3 };

    expect(await buscar({}, { ...paginacao, pagina: 1 })).toMatchObject({
      total: 4,
      editais: [{}, {}, {}],
    });
    expect(await nomes({}, { ...paginacao, pagina: 1 })).toEqual([
      "a",
      "c",
      "b",
    ]);
    expect(await nomes({}, { ...paginacao, pagina: 2 })).toEqual(["d"]);
  });

  test("página depois da última vem vazia, mas com o total", async () => {
    expect(await buscar({}, { porPagina: 3, pagina: 3 })).toEqual({
      total: 4,
      editais: [],
    });
  });

  test("o total respeita os filtros", async () => {
    expect((await buscar({ uf: "SP" }, { porPagina: 1 })).total).toBe(2);
  });
});
