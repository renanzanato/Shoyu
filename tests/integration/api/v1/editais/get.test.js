import { execSync } from "node:child_process";
import database from "infra/database.js";
import arquivo from "models/arquivo.js";
import edital from "models/edital.js";
import item from "models/item.js";
import editais from "pages/api/v1/editais/index.js";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-api-editais-";

// Palavra que só existe nos editais deste teste. Toda busca leva ela junto,
// para os editais de verdade do banco de desenvolvimento não entrarem no
// resultado.
const MARCA = "zzmarcaapi";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function criarEditais() {
  const dados = [
    { nome: "luvas", objeto: "LUVAS DE PROCEDIMENTO", dias: 2, uf: "SP" },
    { nome: "notebooks", objeto: "AQUISIÇÃO DE NOTEBOOKS", dias: 5, uf: "SP" },
    { nome: "merenda", objeto: "GÊNEROS PARA MERENDA", dias: 20, uf: "RJ" },
    { nome: "encerrado", objeto: "LUVAS CIRÚRGICAS", dias: -1, uf: "SP" },
  ];

  for (const { nome, objeto, dias, uf } of dados) {
    await edital.salvar({
      numeroControlePNCP: PREFIXO + nome,
      objetoCompra: `${objeto} ${MARCA}`,
      dataEncerramentoProposta: daquiADias(dias),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      valorTotalEstimado: 1500.5,
      modalidadeId: 6,
      modalidadeNome: "Pregão - Eletrônico",
      orgaoEntidade: { esferaId: "M", razaoSocial: "MUNICIPIO DE TESTE" },
      unidadeOrgao: {
        ufSigla: uf,
        codigoIbge: "3550308",
        municipioNome: "São Paulo",
      },
    });
  }

  await database.query({
    text: "UPDATE editais SET ramos = '{saude}' WHERE numero_controle_pncp = $1;",
    values: [PREFIXO + "luvas"],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

// Chama o endpoint direto, como o Next faria: `consulta` é a query string já
// separada em um objeto de textos.
async function chamar(consulta = {}, { metodo = "GET" } = {}) {
  const resposta = { status: null, corpo: null };

  const response = {
    setHeader() {
      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      // Passa pelo JSON, como na resposta de verdade (datas viram texto).
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
  };

  await editais({ method: metodo, query: consulta }, response);

  return resposta;
}

// Busca só entre os editais deste teste.
function buscar(consulta = {}) {
  return chamar({
    ...consulta,
    palavra: `${consulta.palavra ?? ""} ${MARCA}`.trim(),
  });
}

function nomes(resposta) {
  return resposta.corpo.editais.map((encontrado) =>
    encontrado.numero_controle_pncp.replace(PREFIXO, ""),
  );
}

describe("busca", () => {
  test("devolve os editais abertos, o total e os filtros aplicados", async () => {
    const resposta = await buscar();

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toEqual({
      total: 3,
      pagina: 1,
      por_pagina: 20,
      total_paginas: 1,
      filtros: { palavra: MARCA },
      editais: [expect.any(Object), expect.any(Object), expect.any(Object)],
    });
    // Prazo mais próximo primeiro; o encerrado não aparece.
    expect(nomes(resposta)).toEqual(["luvas", "notebooks", "merenda"]);
  });

  test("cada edital vem com o resumo", async () => {
    const resposta = await buscar({ palavra: "luva" });

    expect(resposta.corpo.editais).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        numero_controle_pncp: PREFIXO + "luvas",
        objeto_compra: `LUVAS DE PROCEDIMENTO ${MARCA}`,
        modalidade_id: 6,
        modalidade_nome: "Pregão - Eletrônico",
        orgao_razao_social: "MUNICIPIO DE TESTE",
        orgao_esfera_id: "M",
        unidade_uf_sigla: "SP",
        unidade_municipio_nome: "São Paulo",
        unidade_codigo_ibge: "3550308",
        valor_total_estimado: 1500.5,
        data_encerramento_proposta: expect.stringMatching(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        ),
        ramos: [{ id: "saude", nome: "Saúde" }],
        link_original: null,
        link_pncp: null,
        arquivo_principal: null,
        detalhes_coletados_em: null,
        itens_encontrados: [],
        total_itens_encontrados: 0,
        // Nada no PNCP impede uma proposta nova (models/elegibilidade.js).
        elegibilidade: null,
      },
    ]);
  });

  test("edital que ainda não foi classificado vem sem ramos", async () => {
    const resposta = await buscar({ palavra: "notebook" });

    expect(resposta.corpo.editais[0].ramos).toEqual([]);
  });

  test("filtros pela query string: ?uf=SP&palavra=luva&prazo_dias=7", async () => {
    const resposta = await buscar({
      uf: "SP",
      palavra: "luva",
      prazo_dias: "7",
    });

    expect(resposta.status).toBe(200);
    expect(nomes(resposta)).toEqual(["luvas"]);
    expect(resposta.corpo.total).toBe(1);
  });

  test("a resposta mostra os filtros como foram entendidos", async () => {
    const resposta = await buscar({
      uf: "sp",
      valor_min: "1000",
      prazo_dias: "7",
      ramo: "",
    });

    expect(resposta.corpo.filtros).toEqual({
      palavra: MARCA,
      uf: "SP",
      valor_min: 1000,
      // Não foi pedido, mas está valendo: fica à vista.
      incluir_sem_valor: true,
      prazo_dias: 7,
    });
  });

  test("busca sem resultado responde 200 com lista vazia", async () => {
    const resposta = await buscar({ palavra: "trator" });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      total: 0,
      total_paginas: 0,
      editais: [],
    });
  });
});

describe("paginação", () => {
  test("pagina e por_pagina", async () => {
    const primeira = await buscar({ por_pagina: "2" });

    expect(primeira.corpo).toMatchObject({
      total: 3,
      pagina: 1,
      por_pagina: 2,
      total_paginas: 2,
    });
    expect(nomes(primeira)).toEqual(["luvas", "notebooks"]);

    const segunda = await buscar({ por_pagina: "2", pagina: "2" });

    expect(segunda.corpo).toMatchObject({ total: 3, pagina: 2 });
    expect(nomes(segunda)).toEqual(["merenda"]);
  });

  test("pagina e por_pagina não aparecem entre os filtros", async () => {
    const resposta = await buscar({ por_pagina: "2", pagina: "1" });

    expect(resposta.corpo.filtros).toEqual({ palavra: MARCA });
  });

  test("página depois da última vem vazia, com o total", async () => {
    const resposta = await buscar({ pagina: "9" });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({ total: 3, pagina: 9, editais: [] });
  });

  test("por_pagina aceita até 50", async () => {
    expect((await buscar({ por_pagina: "50" })).status).toBe(200);

    const resposta = await buscar({ por_pagina: "51" });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo).toEqual({
      erro: "Filtros inválidos.",
      detalhes: [
        {
          filtro: "por_pagina",
          mensagem: "por_pagina deve ser um número inteiro de 1 a 50.",
        },
      ],
    });
  });

  test("pagina ou por_pagina inválidos respondem 400", async () => {
    for (const consulta of [
      { pagina: "0" },
      { pagina: "abc" },
      { pagina: "1.5" },
      { por_pagina: "0" },
      { por_pagina: "-5" },
    ]) {
      const resposta = await buscar(consulta);

      expect(resposta.status).toBe(400);
      expect(resposta.corpo.erro).toBe("Filtros inválidos.");
    }

    expect((await buscar({ pagina: "0" })).corpo.detalhes).toEqual([
      {
        filtro: "pagina",
        mensagem: "pagina deve ser um número inteiro a partir de 1.",
      },
    ]);
  });
});

describe("filtro inválido", () => {
  test("responde 400 com a explicação", async () => {
    const resposta = await buscar({ uf: "XX" });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo).toEqual({
      erro: "Filtros inválidos.",
      detalhes: [
        {
          filtro: "uf",
          mensagem:
            'A UF "XX" não existe. Use a sigla de um estado, como SP ou RJ.',
        },
      ],
    });
  });

  test("explica todos os problemas de uma vez, inclusive os da paginação", async () => {
    const resposta = await buscar({
      valor_min: "-10",
      prazo_dias: "amanhã",
      estado: "SP",
      pagina: "0",
    });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.detalhes.map((detalhe) => detalhe.filtro)).toEqual([
      "pagina",
      "estado",
      "valor_min",
      "prazo_dias",
    ]);
  });
});

test("método que não é GET: 405", async () => {
  const resposta = await chamar({}, { metodo: "POST" });

  expect(resposta.status).toBe(405);
  expect(resposta.corpo).toEqual({ erro: "Método não permitido." });
});

describe("pelo servidor de verdade", () => {
  const URL_DOS_EDITAIS = "http://localhost:3000/api/v1/editais";

  test("busca com a query string", async () => {
    const consulta = new URLSearchParams({
      uf: "SP",
      palavra: `luva ${MARCA}`,
      prazo_dias: "7",
    });

    const resposta = await fetch(`${URL_DOS_EDITAIS}?${consulta}`);
    const corpo = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(corpo.total).toBe(1);
    expect(corpo.editais[0].numero_controle_pncp).toBe(PREFIXO + "luvas");
    expect(corpo.filtros).toEqual({
      palavra: `luva ${MARCA}`,
      uf: "SP",
      prazo_dias: 7,
    });
  });

  test("?palavra=luva&uf=SP&prazo_dias=15 traz o que a mensagem precisa", async () => {
    const nome = PREFIXO + "hospital";

    await edital.salvar({
      numeroControlePNCP: nome,
      objetoCompra: `MATERIAL HOSPITALAR ${MARCA}`,
      dataEncerramentoProposta: daquiADias(10),
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 9448,
      orgaoEntidade: { cnpj: "46374500000194" },
      unidadeOrgao: { ufSigla: "SP" },
    });
    await item.substituirDoEdital(nome, [
      { numeroItem: 1, descricao: "SERINGA 10ML" },
      { numeroItem: 2, descricao: "LUVAS DE PROCEDIMENTO M" },
    ]);
    await edital.atualizarBusca(nome);
    await arquivo.substituirDoEdital(nome, [
      {
        sequencialDocumento: 1,
        titulo: "Edital e anexos.pdf",
        tipoDocumentoId: 2,
        tipoDocumentoNome: "Edital",
        url: "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/1",
      },
    ]);

    try {
      const consulta = new URLSearchParams({
        palavra: `luva ${MARCA}`,
        uf: "SP",
        prazo_dias: "15",
      });

      const resposta = await fetch(`${URL_DOS_EDITAIS}?${consulta}`);
      const corpo = await resposta.json();
      const hospital = corpo.editais.find(
        (encontrado) => encontrado.numero_controle_pncp === nome,
      );

      expect(resposta.status).toBe(200);
      expect(hospital).toMatchObject({
        link_original:
          "https://pncp.gov.br/app/editais/46374500000194/2026/9448",
        link_pncp: "https://pncp.gov.br/app/editais/46374500000194/2026/9448",
        arquivo_principal: {
          titulo: "Edital e anexos.pdf",
          tipo_documento_nome: "Edital",
          url: "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/1",
        },
        itens_encontrados: [
          expect.objectContaining({
            numero_item: 2,
            descricao: "LUVAS DE PROCEDIMENTO M",
          }),
        ],
        total_itens_encontrados: 1,
      });
    } finally {
      await database.query({
        text: "DELETE FROM editais WHERE numero_controle_pncp = $1;",
        values: [nome],
      });
    }
  });

  test("filtro inválido: 400", async () => {
    const resposta = await fetch(`${URL_DOS_EDITAIS}?uf=XX`);

    expect(resposta.status).toBe(400);
    expect((await resposta.json()).detalhes[0].filtro).toBe("uf");
  });
});
