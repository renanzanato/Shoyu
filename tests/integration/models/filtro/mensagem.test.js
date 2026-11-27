const database = require("../../../../infra/database.js");
const { semear } = require("../../../semear-edital.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/catalogo.js");

// O que a busca devolve além do resumo, para quem monta a mensagem do edital
// (WhatsApp) não precisar abrir edital por edital: os links, o arquivo
// principal e os itens que bateram com a palavra.

const PREFIXO = "teste-filtro-mensagem-";

// Palavra que só existe nos editais deste teste. Toda busca leva ela junto,
// para os editais de verdade do banco de desenvolvimento não entrarem no
// resultado.
const MARCA = "zzmarcamensagem";

const DAQUI_A_10_DIAS = new Date(
  Date.now() + 10 * 24 * 60 * 60 * 1000,
).toISOString();

async function salvarEdital(nome, objeto, campos = {}, opcoes = {}) {
  await semear(
    {
      numeroControlePNCP: PREFIXO + nome,
      objetoCompra: `${objeto} ${MARCA}`,
      dataEncerramentoProposta: DAQUI_A_10_DIAS,
      dataAtualizacaoGlobal: "2026-09-30T10:39:54",
      anoCompra: 2026,
      sequencialCompra: 9448,
      orgaoEntidade: { cnpj: "46374500000194" },
      ...campos,
    },
    opcoes,
  );
}

function itensDeTeste(descricoes) {
  return descricoes.map((descricao, indice) => ({
    numeroItem: indice + 1,
    descricao,
    quantidade: 10 * (indice + 1),
    unidadeMedida: "Caixa",
    valorUnitarioEstimado: 25.5,
  }));
}

async function salvarItens(nome, descricoes) {
  await edital.hidratarDetalhes(PREFIXO + nome, {
    itens: itensDeTeste(descricoes),
  });
}

function arquivoDoPncp(sequencial, tipoId, tipoNome, titulo, publicacao) {
  return {
    sequencialDocumento: sequencial,
    titulo,
    tipoDocumentoId: tipoId,
    tipoDocumentoNome: tipoNome,
    url: `https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/${sequencial}`,
    dataPublicacaoPncp: publicacao,
  };
}

async function buscarUm(palavra = "", outrosFiltros = {}) {
  const resultado = await filtro.buscar(
    filtro.validar({ ...outrosFiltros, palavra: `${palavra} ${MARCA}`.trim() }),
  );

  expect(resultado.editais).toHaveLength(1);

  return resultado.editais[0];
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

beforeEach(limpar);
afterAll(limpar);

describe("links", () => {
  test("o link do original é o do sistema de origem, e o do PNCP vem sempre", async () => {
    await salvarEdital("com-origem", "LUVAS", {
      linkSistemaOrigem: "https://compras.exemplo.gov.br/pregao/123",
    });

    expect(await buscarUm()).toMatchObject({
      link_original: "https://compras.exemplo.gov.br/pregao/123",
      link_pncp: "https://pncp.gov.br/app/editais/46374500000194/2026/9448",
    });
  });

  test("sem sistema de origem, o original é a página do PNCP", async () => {
    await salvarEdital("sem-origem", "LUVAS");

    expect(await buscarUm()).toMatchObject({
      link_original: "https://pncp.gov.br/app/editais/46374500000194/2026/9448",
      link_pncp: "https://pncp.gov.br/app/editais/46374500000194/2026/9448",
    });
  });
});

describe("arquivo principal", () => {
  test("o Edital vem antes do Aviso e do Termo de Referência", async () => {
    await salvarEdital(
      "com-edital",
      "LUVAS",
      {},
      {
        arquivos: [
          arquivoDoPncp(
            1,
            4,
            "Termo de Referência",
            "tr.pdf",
            "2026-11-11T10:00:00",
          ),
          arquivoDoPncp(
            2,
            2,
            "Edital",
            "Edital e anexos.pdf",
            "2026-11-11T10:42:40",
          ),
          arquivoDoPncp(
            3,
            1,
            "Aviso de Contratação Direta",
            "aviso.pdf",
            "2026-11-12T09:00:00",
          ),
        ],
      },
    );

    expect((await buscarUm()).arquivo_principal).toEqual({
      titulo: "Edital e anexos.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/2",
    });
  });

  test("sem Edital, vale o Aviso de Contratação Direta mais recente (caso da dispensa)", async () => {
    // Como o fixture 46634044000174-2024-166: avisos e termos de referência
    // republicados, com o título entre aspas.
    await salvarEdital(
      "dispensa",
      "LOCAÇÃO DE BANHEIROS QUÍMICOS",
      {},
      {
        arquivos: [
          arquivoDoPncp(
            1,
            1,
            "Aviso de Contratação Direta",
            '"aviso.compras.312.pdf"',
            "2024-08-19T15:48:17",
          ),
          arquivoDoPncp(
            2,
            4,
            "Termo de Referência",
            '"12.tr.pdf"',
            "2024-08-19T15:49:11",
          ),
          arquivoDoPncp(
            3,
            1,
            "Aviso de Contratação Direta",
            '"aviso.compras.cpl.312-atualizado.pdf"',
            "2024-08-21T15:26:38",
          ),
          arquivoDoPncp(
            4,
            4,
            "Termo de Referência",
            '"termo.de.referencia.atualizado.cpl.312.pdf"',
            "2024-08-21T15:27:08",
          ),
        ],
      },
    );

    expect((await buscarUm()).arquivo_principal).toEqual({
      titulo: "aviso.compras.cpl.312-atualizado.pdf",
      tipo_documento_nome: "Aviso de Contratação Direta",
      url: "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/3",
    });
  });

  test("sem Edital nem Aviso, vale o Termo de Referência", async () => {
    await salvarEdital(
      "so-tr",
      "LUVAS",
      {},
      {
        arquivos: [
          arquivoDoPncp(
            1,
            99,
            "Outros",
            "planilha.xlsx",
            "2026-11-12T10:00:00",
          ),
          arquivoDoPncp(
            2,
            4,
            "Termo de Referência",
            "tr.pdf",
            "2026-11-11T10:00:00",
          ),
        ],
      },
    );

    expect((await buscarUm()).arquivo_principal.titulo).toBe("tr.pdf");
  });

  test("sem nenhum desses tipos, vale o arquivo mais recente de qualquer tipo", async () => {
    await salvarEdital(
      "outros",
      "LUVAS",
      {},
      {
        arquivos: [
          arquivoDoPncp(1, 99, "Outros", "antigo.pdf", "2026-11-10T10:00:00"),
          arquivoDoPncp(2, 99, "Outros", "novo.pdf", "2026-11-12T10:00:00"),
        ],
      },
    );

    expect((await buscarUm()).arquivo_principal.titulo).toBe("novo.pdf");
  });

  test("no empate de tipo, prefere Edital antes de Planilha ou Minuta mais recentes", async () => {
    await salvarEdital(
      "empate-titulo",
      "LUVAS",
      {},
      {
        arquivos: [
          arquivoDoPncp(
            1,
            2,
            "Edital",
            "Edital PE 12.pdf",
            "2026-11-10T10:00:00",
          ),
          arquivoDoPncp(
            2,
            2,
            "Edital",
            "Planilha Orçamentária.xlsx",
            "2026-11-12T10:00:00",
          ),
          arquivoDoPncp(
            3,
            2,
            "Edital",
            "Minuta do Contrato.pdf",
            "2026-11-13T10:00:00",
          ),
        ],
      },
    );

    expect((await buscarUm()).arquivo_principal).toEqual({
      titulo: "Edital PE 12.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/pncp-api/v1/orgaos/46374500000194/compras/2026/9448/arquivos/1",
    });
  });

  test("sem arquivos, vem null", async () => {
    await salvarEdital("sem-arquivos", "LUVAS");

    expect((await buscarUm()).arquivo_principal).toBeNull();
  });
});

describe("itens encontrados", () => {
  test("até 3 itens que têm a palavra, com o total deles", async () => {
    await salvarEdital("hospitalar", "MATERIAL HOSPITALAR");
    await salvarItens("hospitalar", [
      "SERINGA 10ML",
      "LUVA DE PROCEDIMENTO TAMANHO P",
      "GAZE ESTÉRIL",
      "LUVA DE PROCEDIMENTO TAMANHO M",
      "LUVAS CIRÚRGICAS ESTÉREIS 7,5",
      "LUVA NITRÍLICA TAMANHO G",
    ]);

    const encontrado = await buscarUm("luva");

    expect(encontrado.total_itens_encontrados).toBe(4);
    expect(encontrado.itens_encontrados).toEqual([
      {
        numero_item: 2,
        descricao: "LUVA DE PROCEDIMENTO TAMANHO P",
        quantidade: 20,
        unidade_medida: "Caixa",
        valor_unitario_estimado: 25.5,
      },
      expect.objectContaining({ numero_item: 4 }),
      expect.objectContaining({ numero_item: 5 }),
    ]);
  });

  test("ignora acento, maiúscula e plural, como a busca do edital", async () => {
    await salvarEdital("informatica", "AQUISIÇÃO DE EQUIPAMENTOS");
    await salvarItens("informatica", ["NOTEBOOKS DE INFORMÁTICA", "CADEIRA"]);

    const encontrado = await buscarUm("notebook informatica");

    expect(encontrado.itens_encontrados.map((i) => i.numero_item)).toEqual([1]);
  });

  test("com mais de uma palavra, os itens com mais delas vêm primeiro", async () => {
    await salvarEdital("varias", "MATERIAL DE LIMPEZA");
    await salvarItens("varias", [
      "LUVA DE BORRACHA",
      "PAPEL HIGIÊNICO",
      "LUVA NITRÍLICA",
      "SACO DE LIXO",
    ]);

    const encontrado = await buscarUm("luva nitrilica");

    expect(encontrado.itens_encontrados.map((i) => i.numero_item)).toEqual([
      3, 1,
    ]);
  });

  test("palavra só no objeto: nenhum item encontrado", async () => {
    await salvarEdital("objeto", "AQUISIÇÃO DE LUVAS");
    await salvarItens("objeto", ["ITEM 1", "ITEM 2"]);

    const encontrado = await buscarUm("luva");

    expect(encontrado.itens_encontrados).toEqual([]);
    expect(encontrado.total_itens_encontrados).toBe(0);
  });

  test("sem palavra, não há itens encontrados", async () => {
    await salvarEdital("sem-palavra", "LUVAS");
    await salvarItens("sem-palavra", ["LUVA"]);

    const encontrado = await buscarUm();

    expect(encontrado.itens_encontrados).toEqual([]);
    expect(encontrado.total_itens_encontrados).toBe(0);
  });

  describe("com ramo, deixa de fora o item que contradiz o ramo", () => {
    // Credenciamento que mistura material de construção com EPI: o edital é
    // EPI de verdade, mas a luva de PVC não é a luva que se procura.
    async function salvarMisturado() {
      await salvarEdital(
        "misturado",
        "CREDENCIAMENTO DE MATERIAIS",
        {},
        {
          itens: itensDeTeste([
            "luva 100 mm de pvc ,esgoto",
            "LUVA DE CORRER PARA TUBO ROSCAVEL, PVC, 1 1/2",
            "LUVA NITRÍLICA PARA PROCEDIMENTO, TAMANHO M",
            "luva 40 mm de pvc ,esgoto",
            "LUVA DE RASPA DE COURO",
          ]),
          ramos: ["epi", "obras"],
        },
      );
    }

    test("ramo=epi: só as luvas de mão, e o total conta só elas", async () => {
      await salvarMisturado();

      const encontrado = await buscarUm("luva", { ramo: "epi" });

      expect(encontrado.itens_encontrados.map((i) => i.numero_item)).toEqual([
        3, 5,
      ]);
      expect(encontrado.total_itens_encontrados).toBe(2);
    });

    test("sem ramo, ficam todos os itens com a palavra", async () => {
      await salvarMisturado();

      const encontrado = await buscarUm("luva");

      expect(encontrado.total_itens_encontrados).toBe(5);
      expect(encontrado.itens_encontrados).toHaveLength(3);
    });

    test("ramo sem exceções (obras) não tira nada", async () => {
      await salvarMisturado();

      const encontrado = await buscarUm("luva", { ramo: "obras" });

      expect(encontrado.total_itens_encontrados).toBe(5);
    });
  });

  test("palavra excluída com - não escolhe item", async () => {
    await salvarEdital("exclusao", "MATERIAL");
    await salvarItens("exclusao", ["LUVA DE PROCEDIMENTO", "SERINGA"]);

    const encontrado = await buscarUm("luva -cirurgica");

    expect(encontrado.itens_encontrados.map((i) => i.numero_item)).toEqual([1]);
  });
});

test("diz se os itens e arquivos já foram coletados", async () => {
  await salvarEdital("pendente", "LUVAS");

  expect((await buscarUm()).detalhes_coletados_em).toBeNull();

  await edital.hidratarDetalhes(PREFIXO + "pendente", {
    itens: [],
    arquivos: [],
  });

  expect((await buscarUm()).detalhes_coletados_em).toEqual(expect.any(Date));
});
