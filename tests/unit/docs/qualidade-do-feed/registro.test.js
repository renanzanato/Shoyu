const fs = require("node:fs");
const path = require("node:path");
const registro = require("../../../../docs/qualidade-do-feed/registro.js");

// O registro de cada edital da amostra do feed comparada com o PNCP e a
// plataforma de origem (docs/qualidade-do-feed/README.md). Cada edital tem
// de registrar: número de controle PNCP, URLs públicas, modalidade, datas e
// horários, fase observada e horário da verificação.

const PASTA = path.join(__dirname, "../../../../docs/qualidade-do-feed");

function completo() {
  return {
    numero_controle_pncp: "87455531000157-1-000055/2026",
    modalidade: "Pregão - Eletrônico",
    orgao: "MUNICIPIO DE PELOTAS",
    uf: "RS",
    urls: {
      pncp: "https://pncp.gov.br/app/editais/87455531000157/2026/55",
      origem:
        "https://www.portaldecompraspublicas.com.br/processos/RS/x-468231",
      motivo_sem_origem: null,
    },
    feed: {
      situacao: "Divulgada no PNCP",
      abertura: "2026-04-01T11:00:00.000Z",
      encerramento: "2026-11-25T11:30:00.000Z",
      atualizado_em: "2026-11-19T22:54:07.014Z",
    },
    pncp: {
      verificado_em: "2026-11-20T13:00:00.000Z",
      status_http: 200,
      situacao: "Divulgada no PNCP",
      publicacao: "2026-03-20T10:00:00.000Z",
      abertura: "2026-04-01T11:00:00.000Z",
      encerramento: "2026-11-25T11:30:00.000Z",
      atualizacao: "2026-11-01T10:00:00.000Z",
      fase: "aberta",
      motivo: "Divulgada no PNCP, prazo no futuro",
    },
    origem: {
      verificado_em: "2026-11-20T13:01:00.000Z",
      como: "http",
      status_http: 200,
      resultado: "lida",
      fase: "aberta",
      texto: "Recebendo propostas",
      encerramento: "2026-11-25T11:30:00.000Z",
    },
    fase_observada: { fase: "aberta", fonte: "origem" },
  };
}

describe("camposFaltando", () => {
  test("registro completo não falta nada", () => {
    expect(registro.camposFaltando(completo())).toEqual([]);
  });

  test("origem com URL tem de ter o horário da verificação", () => {
    const r = completo();
    delete r.origem.verificado_em;

    expect(registro.camposFaltando(r)).toEqual(["origem.verificado_em"]);
  });

  test("sem URL da origem, tem de dizer por quê", () => {
    const r = completo();
    r.urls.origem = null;
    r.origem = {
      verificado_em: "2026-11-20T13:00:00.000Z",
      como: null,
      status_http: null,
      resultado: "sem_link",
      fase: "desconhecida",
      texto: null,
      encerramento: null,
    };

    expect(registro.camposFaltando(r)).toEqual(["urls.motivo_sem_origem"]);

    r.urls.motivo_sem_origem = "O PNCP não traz o linkSistemaOrigem";
    expect(registro.camposFaltando(r)).toEqual([]);
  });

  test("datas: a chave tem de existir, mesmo que o PNCP não traga a data", () => {
    const r = completo();
    delete r.pncp.encerramento;
    delete r.feed.abertura;
    r.pncp.abertura = null;

    expect(registro.camposFaltando(r)).toEqual([
      "feed.abertura",
      "pncp.encerramento",
    ]);
  });

  test("fase e horário do PNCP são obrigatórios", () => {
    const r = completo();
    r.pncp.fase = "";
    r.pncp.verificado_em = "ontem";
    r.fase_observada = { fase: "talvez", fonte: "pncp" };

    expect(registro.camposFaltando(r)).toEqual([
      "pncp.verificado_em",
      "pncp.fase",
      "fase_observada.fase",
    ]);
  });

  test("número de controle e URL do PNCP no formato certo", () => {
    const r = completo();
    r.numero_controle_pncp = "87455531000157/2026/55";
    r.urls.pncp = "https://pncp.gov.br/api/consulta/v1/x";
    r.modalidade = "";

    expect(registro.camposFaltando(r)).toEqual([
      "numero_controle_pncp",
      "urls.pncp",
      "modalidade",
    ]);
  });
});

describe("faseNoPncp", () => {
  const AGORA = "2026-11-20T13:00:00.000Z";
  const base = {
    situacao: "Divulgada no PNCP",
    encerramento: "2026-11-25T11:30:00.000Z",
    valor_homologado: null,
    itens: { total: 2, situacao: { "Em andamento": 2 }, com_resultado: 0 },
  };

  test("divulgada com prazo no futuro: aberta", () => {
    expect(registro.faseNoPncp(base, AGORA).fase).toBe("aberta");
  });

  test("suspensa", () => {
    expect(
      registro.faseNoPncp({ ...base, situacao: "Suspensa" }, AGORA).fase,
    ).toBe("suspensa");
  });

  test("revogada ou anulada: encerrada", () => {
    expect(
      registro.faseNoPncp({ ...base, situacao: "Revogada" }, AGORA).fase,
    ).toBe("encerrada");
    expect(
      registro.faseNoPncp({ ...base, situacao: "Anulada" }, AGORA).fase,
    ).toBe("encerrada");
  });

  test("item com resultado ou valor homologado: encerrada", () => {
    expect(
      registro.faseNoPncp(
        { ...base, itens: { ...base.itens, com_resultado: 1 } },
        AGORA,
      ).fase,
    ).toBe("encerrada");
    expect(
      registro.faseNoPncp({ ...base, valor_homologado: 10 }, AGORA).fase,
    ).toBe("encerrada");
  });

  test("todos os itens cancelados: encerrada", () => {
    expect(
      registro.faseNoPncp(
        { ...base, itens: { total: 2, situacao: { Cancelado: 2 } } },
        AGORA,
      ).fase,
    ).toBe("encerrada");
  });

  test("prazo vencido: encerrada", () => {
    expect(
      registro.faseNoPncp(
        { ...base, encerramento: "2026-11-19T11:30:00.000Z" },
        AGORA,
      ).fase,
    ).toBe("encerrada");
  });

  test("sem resposta do PNCP: desconhecida", () => {
    expect(registro.faseNoPncp({ situacao: undefined }, AGORA).fase).toBe(
      "desconhecida",
    );
  });
});

describe("resultadoDaOrigem", () => {
  test("Cloudflare", () => {
    expect(
      registro.resultadoDaOrigem({
        url: "https://app2.licitardigital.com.br/pesquisa/1",
        status: 403,
        titulo: "Um momento…",
        texto: "Executando verificação de segurança ... Cloudflare",
      }),
    ).toBe("bloqueada_cloudflare");
  });

  test("Compras.gov.br sem conteúdo: captcha", () => {
    expect(
      registro.resultadoDaOrigem({
        url: "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1",
        status: 200,
        titulo: "Compras.gov.br",
        texto: "Compras eletrônicas",
      }),
    ).toBe("bloqueada_captcha");
  });

  test("link para a página inicial do portal", () => {
    expect(
      registro.resultadoDaOrigem({
        url: "http://lagoadourada.licitapp.com.br/",
        status: 200,
        titulo: "Licitapp",
        texto: "x".repeat(800),
      }),
    ).toBe("pagina_inicial");
  });

  test("erro HTTP", () => {
    expect(
      registro.resultadoDaOrigem({
        url: "https://exemplo.com.br/edital/1",
        status: 500,
        texto: "",
      }),
    ).toBe("erro");
  });

  test("página do edital lida", () => {
    expect(
      registro.resultadoDaOrigem({
        url: "https://exemplo.com.br/edital/1",
        status: 200,
        titulo: "Edital",
        texto: "Acolhimento de Propostas até 27/11/2026 09:00",
      }),
    ).toBe("lida");
  });
});

describe("faseNoTexto (página aberta no navegador)", () => {
  test("acolhimento ou recebimento de propostas: aberta", () => {
    expect(
      registro.faseNoTexto("Situação: Acolhimento de Propostas").fase,
    ).toBe("aberta");
    expect(registro.faseNoTexto("Lote 1 Recebendo propostas").fase).toBe(
      "aberta",
    );
  });

  test("suspenso", () => {
    expect(registro.faseNoTexto("Situação: Suspenso").fase).toBe("suspensa");
  });

  test("homologado: encerrada", () => {
    expect(registro.faseNoTexto("Situação: Homologado").fase).toBe("encerrada");
  });

  test("sem palavra de fase: desconhecida", () => {
    expect(registro.faseNoTexto("Bem-vindo ao portal").fase).toBe(
      "desconhecida",
    );
  });
});

describe("faseObservada", () => {
  test("a origem lida decide", () => {
    const r = completo();
    r.pncp.fase = "aberta";
    r.origem.fase = "suspensa";

    expect(registro.faseObservada(r)).toEqual({
      fase: "suspensa",
      fonte: "origem",
    });
  });

  test("sem origem, vale o PNCP", () => {
    const r = completo();
    r.origem.resultado = "bloqueada_captcha";
    r.origem.fase = "desconhecida";
    r.pncp.fase = "encerrada";

    expect(registro.faseObservada(r)).toEqual({
      fase: "encerrada",
      fonte: "pncp",
    });
  });
});

describe("linhaDaTabela", () => {
  test("traz todos os campos exigidos, com os dois horários", () => {
    const linha = registro.linhaDaTabela(completo());

    expect(linha).toContain(
      "[87455531000157-1-000055/2026](https://pncp.gov.br/app/editais/87455531000157/2026/55)",
    );
    expect(linha).toContain("Pregão - Eletrônico");
    expect(linha).toContain("01/04/2026 08:00");
    expect(linha).toContain("25/11/2026 08:30");
    expect(linha).toContain("20/11/2026 10:00");
    expect(linha).toContain("20/11/2026 10:01");
    expect(linha).toContain(
      "(https://www.portaldecompraspublicas.com.br/processos/RS/x-468231)",
    );
    expect(linha).toContain("Recebendo propostas");
  });
});

// A amostra registrada (AAAA-MM-DD-registro.json) cumpre tudo, edital por
// edital.
describe("amostras registradas", () => {
  const arquivos = fs
    .readdirSync(PASTA)
    .filter((nome) => /^\d{4}-\d{2}-\d{2}-registro\.json$/.test(nome));

  test("existe pelo menos uma amostra registrada", () => {
    expect(arquivos.length).toBeGreaterThan(0);
  });

  test.each(arquivos)("%s: 30 editais, nenhum campo faltando", (nome) => {
    const registros = JSON.parse(
      fs.readFileSync(path.join(PASTA, nome), "utf8"),
    );
    const faltando = registros
      .map((r) => [r.numero_controle_pncp, registro.camposFaltando(r)])
      .filter(([, campos]) => campos.length > 0);

    expect(registros).toHaveLength(30);
    expect(faltando).toEqual([]);
  });
});
