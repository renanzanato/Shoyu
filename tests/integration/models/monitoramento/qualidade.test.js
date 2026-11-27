const database = require("../../../../infra/database.js");
const { semear } = require("../../../semear-edital.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/catalogo.js");
const monitoramento = require("../../../../models/monitoramento.js");

// Indicadores de qualidade por execução (issue #6). Precisa do banco no ar
// (npm run services:up).
beforeAll(async () => {
  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-qualidade-";
const MARCA = "zzmarcaqualidadedofeed";
const PCP = "https://www.portaldecompraspublicas.com.br/processos/1";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Um edital para cada motivo de exclusão, na ordem do filtro, mais os que
// ficam no feed. `motivo` é o esperado; undefined = fora do universo (prazo
// vencido em todas as fontes).
const EDITAIS = [
  { nome: "no-feed", motivo: null },
  {
    nome: "sem-conferencia",
    conferidoHaHoras: 4,
    motivo: "sem_conferencia_recente",
  },
  // Dois motivos: vale o primeiro da ordem do filtro.
  {
    nome: "suspensa-e-sem-conferencia",
    situacao: 4,
    conferidoHaHoras: 4,
    motivo: "sem_conferencia_recente",
  },
  { nome: "com-contrato", ato: "contrato", motivo: "ato_da_compra" },
  { nome: "suspensa", situacao: 4, motivo: "situacao_da_compra" },
  {
    nome: "ja-disputado",
    itens: [{ numeroItem: 1, descricao: "Barras", temResultado: true }],
    motivo: "item_com_resultado",
  },
  {
    nome: "itens-cancelados",
    itens: [{ numeroItem: 1, descricao: "Barras", situacaoCompraItem: 3 }],
    motivo: "sem_item_em_andamento",
  },
  {
    nome: "origem-encerrada",
    origem: "encerrada",
    motivo: "fechou_na_origem",
  },
  { nome: "abertura-no-futuro", aberturaEmDias: 5, motivo: "ainda_nao_abriu" },
  { nome: "sem-prazo", encerramentoEmDias: null, motivo: "sem_prazo" },
  {
    nome: "data-errada",
    abertura: "2024-07-29T15:31:36",
    motivo: "prazo_implausivel",
  },
  {
    nome: "compras-gov-aviso",
    link: COMPRAS_GOV,
    arquivos: [{ titulo: "Aviso de Revogação do Pregão 12-2026.pdf" }],
    motivo: "aviso_compras_gov",
  },
  // A origem aberta vale sobre o prazo impossível do PNCP.
  {
    nome: "origem-aberta-prazo-impossivel",
    abertura: "2024-07-29T15:31:36",
    origem: "aberta",
    motivo: null,
  },
  { nome: "prazo-vencido", encerramentoEmDias: -1, motivo: undefined },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    const numero = PREFIXO + dados.nome;

    await semear(
      {
        numeroControlePNCP: numero,
        objetoCompra: `OBJETO ${MARCA}`,
        modalidadeId: 6,
        modalidadeNome: "Pregão - Eletrônico",
        situacaoCompraId: dados.situacao ?? 1,
        dataAberturaProposta:
          dados.aberturaEmDias !== undefined
            ? daquiADias(dados.aberturaEmDias)
            : (dados.abertura ?? daquiADias(-5)),
        dataEncerramentoProposta:
          dados.encerramentoEmDias === null
            ? null
            : daquiADias(dados.encerramentoEmDias ?? 30),
        dataAtualizacaoGlobal: "2026-11-01T10:00:00",
        linkSistemaOrigem: dados.link ?? PCP,
        anoCompra: 2026,
        sequencialCompra: 1,
        orgaoEntidade: {
          cnpj: "46374500000194",
          razaoSocial: "ÓRGÃO DE TESTE",
        },
        unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
      },
      {
        itens: dados.itens,
        arquivos: dados.arquivos?.map((dadosDoArquivo, indice) => ({
          sequencialDocumento: indice + 1,
          url: `https://pncp.gov.br/arquivo/${indice + 1}`,
          dataPublicacaoPncp: "2026-11-02T10:00:00",
          ...dadosDoArquivo,
        })),
      },
    );

    if (dados.ato) {
      await database.query({
        text: `
          INSERT INTO atos_da_compra (
            numero_controle_pncp, numero_controle_pncp_compra, tipo,
            data_assinatura, fornecedor, cancelado, dados_pncp
          )
          VALUES ($1 || '-ato', $1, $2, '2026-06-08', 'FORNECEDOR', false, '{}');
        `,
        values: [numero, dados.ato],
      });
    }

    if (dados.origem) {
      await database.query({
        text: `
          INSERT INTO conferencias_na_origem (
            edital_id, conferido_em, plataforma, url, fase, texto, encerramento,
            estado, confirmado_em, valido_ate, tentativa_resultado
          )
          SELECT id, now(), 'portal_de_compras_publicas', $2, $3, 'TEXTO',
            CASE WHEN $3::text = 'aberta' THEN now() + interval '5 days' END,
            CASE WHEN $3::text = 'aberta' THEN 'aceitando' ELSE 'nao_aceitando' END,
            now(), now() + interval '3 hours', 'confirmado'
          FROM editais WHERE numero_controle_pncp = $1;
        `,
        values: [numero, PCP, dados.origem],
      });
    }

    if (dados.conferidoHaHoras !== undefined) {
      await database.query({
        text: `
          UPDATE conferencias
          SET conferido_em = now() - make_interval(hours => $2)
          FROM editais
          WHERE editais.id = conferencias.edital_id
            AND editais.numero_controle_pncp = $1;
        `,
        values: [numero, dados.conferidoHaHoras],
      });
    }
  }
}

let idsDasColetas = [];

async function limpar() {
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await limparColetas();
}

async function limparColetas() {
  await database.query({
    text: "DELETE FROM coletas WHERE id = ANY($1);",
    values: [idsDasColetas],
  });
  idsDasColetas = [];
}

// Uma linha de coleta; `haMinutos` diz quando começou.
async function inserirColeta({ haMinutos, duracaoMinutos = 5, ...campos }) {
  const colunas = Object.keys(campos);
  const resultado = await database.query({
    text: `
      INSERT INTO coletas (iniciada_em, finalizada_em ${colunas.map((coluna) => `, ${coluna}`).join("")})
      VALUES (
        now() - make_interval(mins => $1),
        CASE WHEN $2::int IS NULL THEN NULL
          ELSE now() - make_interval(mins => $1) + make_interval(mins => $2) END
        ${colunas.map((_, indice) => `, $${indice + 3}`).join("")}
      )
      RETURNING id;
    `,
    values: [haMinutos, duracaoMinutos, ...Object.values(campos)],
  });

  idsDasColetas.push(resultado.rows[0].id);

  return resultado.rows[0].id;
}

async function motivosDos(numeros) {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, motivo, plataforma, verificado_na_origem
      FROM (${monitoramento.consultaDosAbertosPeloPrazo()}) AS abertos
      WHERE numero_controle_pncp = ANY($1);
    `,
    values: [numeros],
  });

  return Object.fromEntries(
    resultado.rows.map((linha) => [
      linha.numero_controle_pncp,
      {
        motivo: linha.motivo,
        plataforma: linha.plataforma,
        verificadoNaOrigem: linha.verificado_na_origem,
      },
    ]),
  );
}

describe("editais fora do feed por motivo", () => {
  test("cada edital cai no primeiro motivo da ordem do filtro", async () => {
    const motivos = await motivosDos(EDITAIS.map(({ nome }) => PREFIXO + nome));

    for (const { nome, motivo } of EDITAIS) {
      expect([nome, motivos[PREFIXO + nome]?.motivo]).toEqual([nome, motivo]);
    }

    expect(motivos[PREFIXO + "origem-aberta-prazo-impossivel"]).toEqual({
      motivo: null,
      plataforma: "portal_de_compras_publicas",
      verificadoNaOrigem: true,
    });
  });

  test("sem motivo é o mesmo que aparecer na busca", async () => {
    const motivos = await motivosDos(EDITAIS.map(({ nome }) => PREFIXO + nome));
    const naBusca = await filtro.buscar(filtro.validar({ palavra: MARCA }));

    const semMotivo = Object.entries(motivos)
      .filter(([, { motivo }]) => motivo === null)
      .map(([numero]) => numero)
      .sort();

    expect(
      naBusca.editais.map((achado) => achado.numero_controle_pncp).sort(),
    ).toEqual(semMotivo);
  });

  test("no banco inteiro: no_feed é o total da busca e a soma fecha", async () => {
    const [indicadores, busca] = await Promise.all([
      (await monitoramento.qualidade()).indicadores,
      filtro.buscar({}),
    ]);
    const { exclusoes, cobertura } = indicadores;

    expect(exclusoes.noFeed).toBe(busca.total);
    expect(
      Object.values(exclusoes.porMotivo).reduce((soma, n) => soma + n, 0),
    ).toBe(exclusoes.abertosPeloPrazo);
    expect(cobertura.reduce((soma, linha) => soma + linha.abertos, 0)).toBe(
      exclusoes.abertosPeloPrazo,
    );
  });
});

describe("cobertura da verificação por plataforma", () => {
  test("plataforma integrada tem cobertura; a sem integração tem a lacuna explícita", async () => {
    const { cobertura } = (await monitoramento.qualidade()).indicadores;
    const porPlataforma = Object.fromEntries(
      cobertura.map((linha) => [linha.plataforma, linha]),
    );

    expect(porPlataforma.portal_de_compras_publicas).toMatchObject({
      nome: "Portal de Compras Públicas",
      integrada: true,
      lacuna: null,
      cobertura: expect.any(Number),
    });
    expect(
      porPlataforma.portal_de_compras_publicas.verificadosNaOrigem,
    ).toBeGreaterThanOrEqual(2);
    expect(porPlataforma.compras_gov).toMatchObject({
      nome: "Compras.gov.br",
      integrada: false,
      lacuna: expect.stringContaining("hCaptcha"),
    });
  });

  test("SQL de classificação concorda com o registro canônico em JS para todos os casos de borda", async () => {
    const plataformas = require("../../../../models/plataformas.js");
    const casos = [
      [null, "sem_link"],
      ["", "sem_link"],
      ["   ", "sem_link"],
      ["https://bllcompras.com/Process/1", "bll"],
      ["https://www.bllcompras.com:443/Process/1", "bll"],
      ["https://bll.org.br/Process/1", "bll_org"],
      ["https://bnccompras.com/Process/1", "bnc"],
      ["https://bnc.org.br/Process/1", "bnc_org"],
      ["https://licitanet.com.br/sessao/1", "licitanet"],
      ["https://portal.licitanet.com.br/sessao/1", "licitanet"],
      ["https://licitacoes-e.bb.com.br/aop-inter-estatico/1", "bb_licitacoes"],
      ["https://licitacoes-e2.bb.com.br/aop-inter-estatico/2", "bb_licitacoes"],
      [
        "  HTTPS://visitante@CNETMOBILE.ESTALEIRO.SERPRO.GOV.BR/x ",
        "compras_gov",
      ],
      ["https://bllcompras.com.evil.com/Process/1", "outros"],
      ["https://evil.com/?next=https://bllcompras.com/x", "outros"],
      ["https://bllcompras.com:senha@evil.com/x", "outros"],
      ["bllcompras.com/Process/1", "outros"],
      ["CONFORME EDITAL", "outros"],
    ];

    for (const [link, esperado] of casos) {
      const resultado = await database.query({
        text: `SELECT ${plataformas.expressaoSqlDaPlataforma("$1::text")} AS plataforma;`,
        values: [link],
      });

      expect([link, resultado.rows[0].plataforma]).toEqual([link, esperado]);

      if (esperado !== "sem_link" && esperado !== "outros") {
        expect(plataformas.identificar(link)?.id).toBe(esperado);
      } else {
        expect(plataformas.identificar(link)).toBeNull();
      }
    }
  });
});

describe("indicadores da coleta", () => {
  afterEach(limparColetas);

  test("última íntegra, execução em andamento e páginas pendentes", async () => {
    await inserirColeta({
      haMinutos: 40,
      duracaoMinutos: 10,
      modo: "incremental",
    });
    await inserirColeta({
      haMinutos: 2,
      duracaoMinutos: null,
      modo: "completa",
      total_paginas: 50,
      paginas_coletadas: 20,
    });

    const { coleta } = (await monitoramento.qualidade()).indicadores;

    expect(coleta.ultimaIntegra.modo).toBe("incremental");
    expect(coleta.ultimaIntegra.atrasoS).toBeGreaterThanOrEqual(30 * 60 - 5);
    expect(coleta.ultimaIntegra.atrasoS).toBeLessThanOrEqual(30 * 60 + 60);
    expect(coleta.ultima).toMatchObject({
      modo: "completa",
      situacao: "em_andamento",
      integra: false,
      paginasPendentes: 30,
    });
    expect(coleta.ultima.emAndamentoHaS).toBeGreaterThanOrEqual(2 * 60 - 5);
    expect(coleta.seguidasSemIntegra).toBe(0);
  });

  test("falhas parciais: páginas e editais com erro, e quantas seguidas", async () => {
    await inserirColeta({ haMinutos: 300, modo: "incremental" });
    await inserirColeta({
      haMinutos: 120,
      modo: "incremental",
      interrompida: true,
    });
    await inserirColeta({
      haMinutos: 60,
      modo: "incremental",
      erros: 2,
      detalhes_dos_erros: JSON.stringify([
        { pagina: 3, erro: "timeout" },
        { pagina: 4, numeroControlePNCP: "x", erro: "Itens e arquivos: 500" },
      ]),
    });

    const { indicadores, alertas } = await monitoramento.qualidade();
    const { coleta } = indicadores;

    expect(coleta.ultima).toMatchObject({
      situacao: "finalizada",
      integra: false,
      erros: 2,
      paginasComErro: 1,
      editaisComErro: 1,
      paginasPendentes: 1,
    });
    expect(coleta.seguidasSemIntegra).toBe(2);
    expect(coleta.ultimaIntegra.atrasoS).toBeGreaterThan(4 * 60 * 60);

    const codigos = alertas.map(({ codigo, nivel }) => `${codigo}:${nivel}`);

    expect(codigos).toContain("coleta_atrasada:critico");
    expect(codigos).toContain("falha_parcial:aviso");
  });

  test("registrarNaColeta grava os indicadores na coleta informada e devolve o lote uniforme", async () => {
    const id = await inserirColeta({ haMinutos: 3, modo: "incremental" });

    const resultado = await monitoramento.registrarNaColeta({ coletaId: id });
    const linha = await database.query({
      text: "SELECT qualidade FROM coletas WHERE id = $1;",
      values: [id],
    });

    expect(resultado).toMatchObject({
      modo: "qualidade",
      coleta_id: id,
      no_feed: resultado.indicadores.exclusoes.noFeed,
      confirmados: resultado.indicadores.origem.confirmados,
      divergencias: resultado.indicadores.origem.divergencias,
      duracao_ms: expect.any(Number),
      proximo: null,
      restantes: 0,
    });
    expect(linha.rows[0].qualidade).toEqual(resultado.indicadores);
    expect(resultado.indicadores.coleta.ultimaIntegra.id).toBe(id);
  });

  test("sem coletaId, registrarNaColeta grava na última coleta concluída e ignora execução em andamento", async () => {
    const concluida = await inserirColeta({
      haMinutos: 10,
      duracaoMinutos: 2,
      modo: "incremental",
    });
    const emAndamento = await inserirColeta({
      haMinutos: 1,
      duracaoMinutos: null,
      modo: "completa",
    });

    const resultado = await monitoramento.registrarNaColeta();

    expect(resultado.coleta_id).toBe(concluida);

    const linhas = await database.query({
      text: "SELECT id, qualidade FROM coletas WHERE id = ANY($1);",
      values: [[concluida, emAndamento]],
    });
    const porId = Object.fromEntries(
      linhas.rows.map((linha) => [linha.id, linha.qualidade]),
    );

    expect(porId[concluida]).toEqual(resultado.indicadores);
    expect(porId[emAndamento]).toBeNull();
  });

  test("registrarNaColeta devolve null para coletaId inexistente e propaga erro de banco", async () => {
    expect(
      await monitoramento.registrarNaColeta({
        coletaId: "00000000-0000-4000-8000-000000000000",
      }),
    ).toBeNull();

    const consulta = jest
      .spyOn(database, "query")
      .mockRejectedValueOnce(new Error("banco caiu"));

    await expect(
      monitoramento.registrarNaColeta({
        coletaId: "00000000-0000-4000-8000-000000000000",
      }),
    ).rejects.toThrow("banco caiu");

    consulta.mockRestore();
  });
});
