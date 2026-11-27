const database = require("../../../../infra/database.js");
const catalogo = require("../../../../models/catalogo.js");
const edital = require("../../../../models/edital.js");

const itensDoPregao = require("../../../fixtures/pncp/itens-13937149000143-2024-2078.json");
const itensSigilosos = require("../../../fixtures/pncp/itens-46374500000194-2026-9448.json");
const arquivosDaDispensa = require("../../../fixtures/pncp/arquivos-46634044000174-2024-166.json");

const PREFIXO = "teste-edital-agregado-";
const MARCA = "zzmarcaagregado";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

function itemPncp(nome, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + nome,
    anoCompra: 2026,
    sequencialCompra: 42,
    objetoCompra: `Aquisição de bens comuns ${MARCA}`,
    dataEncerramentoProposta: daquiADias(15),
    dataAtualizacaoGlobal: "2026-10-01T10:00:00",
    orgaoEntidade: { cnpj: "11111111000111", razaoSocial: "ÓRGÃO TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
    ...campos,
  };
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function estadoNoBanco(numero) {
  const linha = await database.query({
    text: `
      SELECT e.*, c.conferido_em
      FROM editais e
      LEFT JOIN conferencias c ON c.edital_id = e.id
      WHERE e.numero_controle_pncp = $1;
    `,
    values: [numero],
  });

  if (linha.rowCount === 0) {
    return { edital: null, itens: [], arquivos: [] };
  }

  const editalId = linha.rows[0].id;
  const itens = await database.query({
    text: "SELECT * FROM itens WHERE edital_id = $1 ORDER BY numero_item;",
    values: [editalId],
  });
  const arquivos = await database.query({
    text: "SELECT * FROM arquivos WHERE edital_id = $1 ORDER BY sequencial_documento;",
    values: [editalId],
  });

  return {
    edital: linha.rows[0],
    itens: itens.rows,
    arquivos: arquivos.rows,
  };
}

// Intercepta a transação real do Postgres sem substituí-la: registra cada SQL
// executada dentro da transação e permite disparar erro controlado em um passo
// específico para comprovar o ROLLBACK real no banco.
function espionarTransacao({ falharQuando } = {}) {
  const sqls = [];
  const transacaoOriginal = database.transacao;

  const spy = jest.spyOn(database, "transacao").mockImplementation((executar) =>
    transacaoOriginal(async (tx) => {
      const txEspiado = {
        query: async (consulta) => {
          const texto = typeof consulta === "string" ? consulta : consulta.text;
          sqls.push(texto);

          if (falharQuando && falharQuando(texto, sqls.length)) {
            throw new Error("falha controlada na transação do banco");
          }

          return tx.query(consulta);
        },
      };

      return executar(txEspiado);
    }),
  );

  return { spy, sqls };
}

async function buscarPorPalavra(palavra) {
  const resultado = await catalogo.buscar({ palavra: `${palavra} ${MARCA}` });

  return resultado.editais.map((e) => e.numero_controle_pncp);
}

beforeEach(limpar);
afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

describe("gravação de cabeçalho em transação (edital.salvar)", () => {
  test("grava cabeçalho, renova conferência, classifica ramos em memória e calcula busca uma única vez", async () => {
    const numero = PREFIXO + "cabecalho";
    const { spy, sqls } = espionarTransacao();

    const resultado = await edital.salvar(
      itemPncp("cabecalho", {
        objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
      }),
    );

    expect(resultado).toBe("novo");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sqls.filter((sql) => /to_tsvector/i.test(sql))).toHaveLength(1);
    expect(sqls.filter((sql) => /FROM\s+itens/i.test(sql))).toHaveLength(0);

    const estado = await estadoNoBanco(numero);
    expect(estado.edital.ramos).toEqual(["ti"]);
    expect(estado.edital.conferido_em).toBeInstanceOf(Date);
    expect(estado.edital.detalhes_coletados_em).toBeNull();
    expect(await buscarPorPalavra("notebook")).toEqual([numero]);

    // Inalterado não recalcula busca nem mexe nos ramos.
    sqls.length = 0;
    const repetido = await edital.salvar(
      itemPncp("cabecalho", {
        objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
      }),
    );
    expect(repetido).toBe("inalterado");
    expect(sqls.filter((sql) => /to_tsvector/i.test(sql))).toHaveLength(0);
  });

  test("falha controlada no meio da transação de salvar faz rollback completo", async () => {
    const numero = PREFIXO + "rollback-salvar";

    espionarTransacao({
      falharQuando: (texto) => /INSERT\s+INTO\s+conferencias/i.test(texto),
    });

    await expect(
      edital.salvar(
        itemPncp("rollback-salvar", {
          objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
        }),
      ),
    ).rejects.toThrow("falha controlada na transação do banco");

    const estado = await estadoNoBanco(numero);
    expect(estado.edital).toBeNull();
    expect(await buscarPorPalavra("notebook")).toEqual([]);
  });

  test("atualizar cabeçalho de edital já hidratado mantém ramos sincronizados com itens existentes e busca", async () => {
    const numero = PREFIXO + "atualizado-com-itens";
    await edital.semear(
      itemPncp("atualizado-com-itens", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
      {
        itens: [{ numeroItem: 1, descricao: "BATATA inglesa orgânica" }],
        arquivos: [arquivosDaDispensa[0]],
      },
    );

    const { spy, sqls } = espionarTransacao();

    const resultado = await edital.salvar(
      itemPncp("atualizado-com-itens", {
        objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
        dataAtualizacaoGlobal: "2026-10-02T10:00:00",
      }),
    );

    expect(resultado).toBe("atualizado");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sqls.filter((sql) => /to_tsvector/i.test(sql))).toHaveLength(1);

    const estado = await estadoNoBanco(numero);
    expect(estado.edital.ramos).toEqual(["ti", "alimentacao"]);
    expect(estado.edital.detalhes_coletados_em).toBeNull();
    expect(estado.edital.arquivos_coletados_em).toBeNull();
    expect(estado.itens).toHaveLength(1);
    expect(await buscarPorPalavra("notebook")).toEqual([numero]);
    expect(await buscarPorPalavra("batata")).toEqual([numero]);
  });
});

describe("hidratação de detalhes em transação (edital.hidratarDetalhes)", () => {
  test("substitui itens e arquivos, classifica ramos em memória sem reler itens, atualiza busca uma única vez e marca detalhes coletados", async () => {
    const numero = PREFIXO + "hidratar";
    await edital.salvar(
      itemPncp("hidratar", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
    );

    const { spy, sqls } = espionarTransacao();

    const itemDeBatataAberto = {
      ...itensDoPregao[0],
      temResultado: false,
      situacaoCompraItem: 1,
    };

    const resultado = await edital.hidratarDetalhes(numero, {
      itens: [
        itemDeBatataAberto,
        itensSigilosos[0],
        // Item repetido: vale o último.
        { ...itemDeBatataAberto, descricao: "BATATA doce orgânica" },
      ],
      arquivos: arquivosDaDispensa,
    });

    expect(spy).toHaveBeenCalledTimes(1);
    // itensSigilosos[0] é bolsa coletora (saúde) e itensDoPregao[0] é batata (alimentação).
    expect(resultado).toMatchObject({
      itens: 2,
      arquivos: 4,
      ramos: ["saude", "alimentacao"],
    });

    // Não relê a tabela itens do banco nem para ramos nem para busca.
    expect(
      sqls.filter(
        (sql) =>
          /\bJOIN\s+itens\b/i.test(sql) ||
          (/\bFROM\s+itens\b/i.test(sql) &&
            !/\bDELETE\s+FROM\s+itens\b/i.test(sql)),
      ),
    ).toHaveLength(0);
    // Índice textual recalculado exatamente uma vez na hidratação.
    const updatesDeBusca = sqls.filter((sql) => /to_tsvector/i.test(sql));
    expect(updatesDeBusca).toHaveLength(1);
    expect(updatesDeBusca[0]).not.toMatch(/\bFROM\s+itens\b/i);

    const estado = await estadoNoBanco(numero);
    expect(estado.edital.ramos).toEqual(["saude", "alimentacao"]);
    expect(estado.edital.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(await edital.pendentesDeDetalhes([numero])).toEqual([]);

    // Conversões absorvidas de item e arquivo.
    expect(estado.itens).toHaveLength(2);
    const sigiloso = estado.itens.find(
      (i) => i.numero_item === itensSigilosos[0].numeroItem,
    );
    expect(sigiloso).toMatchObject({
      valor_unitario_estimado: null,
      valor_total: null,
      orcamento_sigiloso: true,
      catalogo_codigo_item: "619223",
      ncm_nbs_codigo: "90183999",
    });

    const primeiroArquivo = estado.arquivos.find(
      (a) => a.sequencial_documento === 1,
    );
    // Aspas removidas do título e fuso de Brasília aplicado.
    expect(primeiroArquivo.titulo).toBe("aviso.compras.312.pdf");
    expect(primeiroArquivo.data_publicacao_pncp).toEqual(
      new Date("2024-08-19T18:48:17Z"),
    );

    // Busca textual indexa a descrição deduplicada.
    expect(await buscarPorPalavra("batata")).toEqual([numero]);
    expect(await buscarPorPalavra("organica")).toEqual([numero]);
  });

  test("falha controlada na gravação de arquivos reverte os itens já gravados na mesma transação", async () => {
    const numero = PREFIXO + "rollback-arquivos";
    await edital.salvar(
      itemPncp("rollback-arquivos", {
        objetoCompra: `AQUISIÇÃO DE NOTEBOOKS ${MARCA}`,
      }),
    );

    espionarTransacao({
      falharQuando: (texto) => /INSERT\s+INTO\s+arquivos/i.test(texto),
    });

    await expect(
      edital.hidratarDetalhes(numero, {
        itens: itensDoPregao,
        arquivos: arquivosDaDispensa,
      }),
    ).rejects.toThrow("falha controlada na transação do banco");

    const estado = await estadoNoBanco(numero);
    expect(estado.itens).toEqual([]);
    expect(estado.arquivos).toEqual([]);
    expect(estado.edital.ramos).toEqual(["ti"]);
    expect(estado.edital.detalhes_coletados_em).toBeNull();
    expect(await edital.pendentesDeDetalhes([numero])).toHaveLength(1);
    expect(await buscarPorPalavra("batata")).toEqual([]);
    expect(await buscarPorPalavra("notebook")).toEqual([numero]);
  });

  test("falha controlada ao atualizar ramos, busca e carimbo reverte itens e arquivos inteiros", async () => {
    const numero = PREFIXO + "rollback-final";
    await edital.salvar(
      itemPncp("rollback-final", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
    );

    espionarTransacao({
      falharQuando: (texto) =>
        /UPDATE\s+editais/i.test(texto) && /detalhes_coletados_em/i.test(texto),
    });

    await expect(
      edital.hidratarDetalhes(numero, {
        itens: itensDoPregao,
        arquivos: arquivosDaDispensa,
      }),
    ).rejects.toThrow("falha controlada na transação do banco");

    const estado = await estadoNoBanco(numero);
    expect(estado.itens).toEqual([]);
    expect(estado.arquivos).toEqual([]);
    expect(estado.edital.ramos).toEqual(["nao_classificado"]);
    expect(estado.edital.detalhes_coletados_em).toBeNull();
    expect(await edital.pendentesDeDetalhes([numero])).toHaveLength(1);
    expect(await buscarPorPalavra("batata")).toEqual([]);
  });

  test("falha controlada ao re-hidratar preserva itens, arquivos, ramos e busca anteriores", async () => {
    const numero = PREFIXO + "rollback-rehidratar";
    await edital.semear(
      itemPncp("rollback-rehidratar", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
      {
        itens: [{ numeroItem: 1, descricao: "BATATA inglesa" }],
        arquivos: [arquivosDaDispensa[0]],
      },
    );

    espionarTransacao({
      falharQuando: (texto) =>
        /UPDATE\s+editais/i.test(texto) && /detalhes_coletados_em/i.test(texto),
    });

    await expect(
      edital.hidratarDetalhes(numero, {
        itens: [{ numeroItem: 1, descricao: "NOTEBOOK corporativo" }],
        arquivos: [arquivosDaDispensa[1]],
      }),
    ).rejects.toThrow("falha controlada na transação do banco");

    const estado = await estadoNoBanco(numero);
    expect(estado.itens).toHaveLength(1);
    expect(estado.itens[0].descricao).toBe("BATATA inglesa");
    expect(estado.arquivos).toHaveLength(1);
    expect(estado.arquivos[0].sequencial_documento).toBe(1);
    expect(estado.edital.ramos).toEqual(["alimentacao"]);
    expect(await buscarPorPalavra("batata")).toEqual([numero]);
    expect(await buscarPorPalavra("notebook")).toEqual([]);
  });

  test("hidratar só itens (arquivos adiados) marca detalhes_coletados_em e mantém arquivos_coletados_em nulo; hidratar só arquivos depois preserva itens e ramos", async () => {
    const numero = PREFIXO + "arquivos-adiados";
    await edital.salvar(
      itemPncp("arquivos-adiados", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
    );

    const apenasItens = await edital.hidratarDetalhes(numero, {
      itens: [
        {
          numeroItem: 1,
          descricao: "BATATA inglesa orgânica",
          temResultado: false,
          situacaoCompraItem: 1,
        },
      ],
    });

    expect(apenasItens).toEqual({
      itens: 1,
      arquivos: 0,
      ramos: ["alimentacao"],
    });

    const aposItens = await estadoNoBanco(numero);
    expect(aposItens.edital.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(aposItens.edital.arquivos_coletados_em).toBeNull();
    expect(aposItens.itens).toHaveLength(1);
    expect(aposItens.arquivos).toEqual([]);
    expect(aposItens.edital.ramos).toEqual(["alimentacao"]);

    // Hidratação posterior só de arquivos (sob demanda): preserva itens, ramos e busca.
    const apenasArquivos = await edital.hidratarDetalhes(numero, {
      arquivos: arquivosDaDispensa,
    });

    expect(apenasArquivos).toEqual({
      itens: 0,
      arquivos: 4,
      ramos: ["alimentacao"],
    });

    const aposArquivos = await estadoNoBanco(numero);
    expect(aposArquivos.edital.detalhes_coletados_em).toEqual(
      aposItens.edital.detalhes_coletados_em,
    );
    expect(aposArquivos.edital.arquivos_coletados_em).toBeInstanceOf(Date);
    expect(aposArquivos.itens).toHaveLength(1);
    expect(aposArquivos.arquivos).toHaveLength(4);
    expect(aposArquivos.edital.ramos).toEqual(["alimentacao"]);
    expect(await buscarPorPalavra("batata")).toEqual([numero]);
  });
});

describe("semente coesa do agregado (edital.semear)", () => {
  test("semeia edital completo em transação única, com ramos em memória e busca atualizada uma vez", async () => {
    const numero = PREFIXO + "semeado";
    const { spy, sqls } = espionarTransacao();

    const semeado = await edital.semear(
      itemPncp("semeado", {
        objetoCompra: `MATERIAL HOSPITALAR ${MARCA}`,
      }),
      {
        itens: [
          { numeroItem: 1, descricao: "SERINGA 10ML" },
          { numeroItem: 2, descricao: "LUVA NITRÍLICA TAMANHO M" },
        ],
        arquivos: [arquivosDaDispensa[0]],
      },
    );

    expect(spy).toHaveBeenCalledTimes(1);
    const updatesDeBusca = sqls.filter((sql) => /to_tsvector/i.test(sql));
    expect(updatesDeBusca).toHaveLength(1);
    expect(updatesDeBusca[0]).not.toMatch(/\bFROM\s+itens\b/i);
    expect(
      sqls.filter(
        (sql) =>
          /\bJOIN\s+itens\b/i.test(sql) ||
          (/\bFROM\s+itens\b/i.test(sql) &&
            !/\bDELETE\s+FROM\s+itens\b/i.test(sql)),
      ),
    ).toHaveLength(0);
    expect(semeado).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      numeroControlePNCP: numero,
      resultado: "novo",
      itens: 2,
      arquivos: 1,
      ramos: ["saude", "epi"],
    });

    const estado = await estadoNoBanco(numero);
    expect(estado.edital.id).toBe(semeado.id);
    expect(estado.edital.ramos).toEqual(["saude", "epi"]);
    expect(estado.edital.detalhes_coletados_em).toBeInstanceOf(Date);
    expect(estado.edital.conferido_em).toBeInstanceOf(Date);
    expect(await buscarPorPalavra("seringa")).toEqual([numero]);
  });

  test("aceita ramos explícitos (inclusive ramo de isolamento ou null) e respeita detalhesColetados", async () => {
    const isolado = await edital.semear(itemPncp("isolado"), {
      ramos: ["zzteste"],
    });
    const semClassificacao = await edital.semear(itemPncp("sem-ramo"), {
      ramos: null,
      detalhesColetados: true,
    });

    const estadoIsolado = await estadoNoBanco(isolado.numeroControlePNCP);
    expect(estadoIsolado.edital.ramos).toEqual(["zzteste"]);
    expect(estadoIsolado.edital.detalhes_coletados_em).toBeNull();

    const estadoSemRamo = await estadoNoBanco(
      semClassificacao.numeroControlePNCP,
    );
    expect(estadoSemRamo.edital.ramos).toBeNull();
    expect(estadoSemRamo.edital.detalhes_coletados_em).toBeInstanceOf(Date);
  });

  test("falha controlada na semente faz rollback completo sem deixar cabeçalho órfão", async () => {
    const numero = PREFIXO + "rollback-semear";

    espionarTransacao({
      falharQuando: (texto) => /INSERT\s+INTO\s+arquivos/i.test(texto),
    });

    await expect(
      edital.semear(itemPncp("rollback-semear"), {
        itens: [{ numeroItem: 1, descricao: "SERINGA 10ML" }],
        arquivos: [arquivosDaDispensa[0]],
      }),
    ).rejects.toThrow("falha controlada na transação do banco");

    const estado = await estadoNoBanco(numero);
    expect(estado.edital).toBeNull();
    expect(estado.itens).toEqual([]);
    expect(estado.arquivos).toEqual([]);
  });

  test("semear atualização de arquivos em edital já hidratado sem passar itens ou ramos mantém ramos dos itens", async () => {
    const numero = PREFIXO + "semear-so-arquivos";
    await edital.semear(
      itemPncp("semear-so-arquivos", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
      {
        itens: [{ numeroItem: 1, descricao: "BATATA inglesa" }],
      },
    );

    const atualizado = await edital.semear(
      itemPncp("semear-so-arquivos", {
        objetoCompra: `Aquisição de bens comuns ${MARCA}`,
      }),
      {
        arquivos: [arquivosDaDispensa[0]],
      },
    );

    expect(atualizado.ramos).toEqual(["alimentacao"]);

    const estado = await estadoNoBanco(numero);
    expect(estado.edital.ramos).toEqual(["alimentacao"]);
    expect(estado.itens).toHaveLength(1);
    expect(estado.arquivos).toHaveLength(1);
    expect(await buscarPorPalavra("batata")).toEqual([numero]);
  });
});

describe("arquivosCandidatos", () => {
  test("mantém a ordenação por tipo, prioridade do nome e publicação mais recente", async () => {
    const { id } = await edital.semear(itemPncp("candidatos"), {
      arquivos: [
        {
          sequencialDocumento: 1,
          titulo: "minuta-contrato.pdf",
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          url: "https://pncp.gov.br/arq/1",
          dataPublicacaoPncp: "2026-10-03T10:00:00",
        },
        {
          sequencialDocumento: 2,
          titulo: "edital-pregao.pdf",
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          url: "https://pncp.gov.br/arq/2",
          dataPublicacaoPncp: "2026-10-01T10:00:00",
        },
        {
          sequencialDocumento: 3,
          titulo: "termo-de-referencia.pdf",
          tipoDocumentoId: 4,
          tipoDocumentoNome: "Termo de Referência",
          url: "https://pncp.gov.br/arq/3",
          dataPublicacaoPncp: "2026-10-02T10:00:00",
        },
        {
          sequencialDocumento: 4,
          titulo: "aviso.pdf",
          tipoDocumentoId: 1,
          tipoDocumentoNome: "Aviso de Contratação Direta",
          url: "https://pncp.gov.br/arq/4",
          dataPublicacaoPncp: "2026-10-02T10:00:00",
        },
      ],
    });

    const candidatos = await edital.arquivosCandidatos(id, 3);

    expect(candidatos).toEqual([
      { titulo: "edital-pregao.pdf", url: "https://pncp.gov.br/arq/2" },
      { titulo: "minuta-contrato.pdf", url: "https://pncp.gov.br/arq/1" },
      { titulo: "aviso.pdf", url: "https://pncp.gov.br/arq/4" },
    ]);
  });
});
