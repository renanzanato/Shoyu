const fs = require("node:fs");
const path = require("node:path");
const faseNaOrigem = require("../../../models/fase-na-origem.js");

// Páginas reais das plataformas de origem, baixadas em 20/11/2026 (sem os
// scripts, estilos e ícones). O PNCP dizia "Divulgada" para quase todas.
// O estado: "aceitando", "nao_aceitando" ou "nao_confirmado" (nunca
// confirma o que não deu para ler).
function pagina(nome) {
  return fs.readFileSync(
    path.join(__dirname, "../../fixtures/origem", `${nome}.html`),
    "utf8",
  );
}

const PCP =
  "https://www.portaldecompraspublicas.com.br/processos/MG/Consorcio-1158/CPMP-2-2026-2026-505959";
const PCP_SEM_WWW =
  "https://portaldecompraspublicas.com.br/processos/MG/Municipio-1924/RPE-20-2024-2024-31";
const SELO_ATUAL = `<div
          class="inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1"
        >
          <svg aria-hidden="true"></svg>
          <span>Recebendo propostas</span>
        </div>`;
function paginaComBreadcrumbProcesso() {
  return pagina("pcp-recebendo-propostas-atual")
    .replace(
      /<nav aria-label="Breadcrumb">[\s\S]*?<\/nav>/,
      '<nav aria-label="Breadcrumb"><ol><li><span>Nº do Processo: 2/2026</span></li></ol></nav>',
    )
    .replace(
      /<div class="flex flex-col gap-1">\s*<span>Nº do Processo:<\/span>\s*<span>2\/2026<\/span>\s*<\/div>/,
      "",
    );
}
const BLL =
  "https://bllcompras.com/Process/ProcessView?param1=[gkz]pNSoacj6DdehOd";
const BNC = "https://bnccompras.com/Process/ProcessView?param1=[gkz]BwCJQ7WB";

describe("plataforma", () => {
  test.each([
    [PCP, "portal_de_compras_publicas", "Portal de Compras Públicas"],
    [PCP_SEM_WWW, "portal_de_compras_publicas", "Portal de Compras Públicas"],
    [BLL, "bll", "BLL Compras"],
    [BNC, "bnc", "BNC Compras"],
  ])("%s", (link, id, nome) => {
    expect(faseNaOrigem.plataforma(link)).toEqual({ id, nome });
  });

  test.each([
    [
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
    ],
    ["https://bll.org.br/Process/ProcessView?param1=x"],
    ["https://bnc.org.br/Process/ProcessView?param1=x"],
    ["https://licitanet.com.br/sessao/195943"],
    [
      "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
    ],
    [
      "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/2",
    ],
    ["portaldecompraspublicas.com.br/processos/1"],
    ["https://portaldecompraspublicas.com.br.golpe.com/processos/1"],
    [""],
    [null],
  ])("não lida: %s", (link) => {
    expect(faseNaOrigem.plataforma(link)).toBeNull();
  });
});

// Antes das datas dos fixtures: o prazo da plataforma ainda não passou.
const ANTES = new Date("2026-11-20T12:00:00Z");

describe("Portal de Compras Públicas", () => {
  test("recebendo propostas: aceitando, com o limite para propostas", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-recebendo-propostas"), {
        agora: ANTES,
      }),
    ).toEqual({
      estado: "aceitando",
      fase: "aberta",
      texto: "Recebendo propostas",
      // 23/11/2027 às 11:59 em Brasília.
      encerramento: new Date("2027-11-23T14:59:00Z"),
      motivo: null,
    });
  });

  test("selo atual de recebimento: aceita com processo conferido e limite", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-recebendo-propostas-atual"), {
        edital: { numero_compra: "CPMP 2/2026", processo: "2/2026" },
        agora: ANTES,
      }),
    ).toEqual({
      estado: "aceitando",
      fase: "aberta",
      texto: "Recebendo propostas",
      encerramento: new Date("2027-02-26T11:59:00Z"),
      motivo: null,
    });
  });

  test("extrai 'Nº do Processo' texto único do breadcrumb", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: { numero_compra: "CPMP 2/2026", processo: null },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("compara núcleo do número ignorando prefixo e zeros à esquerda", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: {
          numero_compra: "CPMP 0002/2026",
          processo: "PE 0002/2026",
        },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("numeroCompra conferindo basta, mesmo com processo administrativo divergente", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: {
          numero_compra: "CPMP 2/2026",
          processo: "123/2025",
        },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("processo conferindo basta, mesmo com numeroCompra divergente", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: {
          numero_compra: "CPMP 3/2025",
          processo: "2/2026",
        },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("identificador ilegível não barra o outro que confere", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: {
          numero_compra: "sem numero",
          processo: "2/2026",
        },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("numeroCompra sem ano exige anoCompra compatível", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: { numero_compra: "CPMP 2", processo: null, ano_compra: 2026 },
        agora: ANTES,
      }),
    ).toMatchObject({ estado: "aceitando" });
  });

  test("anoCompra divergente não valida numeroCompra sem ano", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: { numero_compra: "CPMP 2", processo: null, ano_compra: 2025 },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "pagina_de_outro_processo",
    });
  });

  test("numeroCompra sem ano e sem evidência adicional não confirma", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: { numero_compra: "CPMP 2", processo: null },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "identidade_nao_conferida",
    });
  });

  test("número e ano de outro processo continuam não confirmados", () => {
    expect(
      faseNaOrigem.ler(PCP, paginaComBreadcrumbProcesso(), {
        edital: {
          numero_compra: "CPMP 3/2025",
          processo: "3/2025",
        },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "pagina_de_outro_processo",
    });
  });

  test("frase solta fora do selo: não confirma", () => {
    const html = pagina("pcp-recebendo-propostas-atual").replace(
      SELO_ATUAL,
      "<p>Recebendo propostas</p>",
    );

    expect(
      faseNaOrigem.ler(PCP, html, {
        edital: { processo: "2/2026" },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "formato_desconhecido",
    });
  });

  test("mais de um selo de recebimento: não confirma", () => {
    const html = pagina("pcp-recebendo-propostas-atual").replace(
      "</main>",
      `${SELO_ATUAL}\n      </main>`,
    );

    expect(
      faseNaOrigem.ler(PCP, html, {
        edital: { processo: "2/2026" },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      texto: null,
      motivo: "formato_desconhecido",
    });
  });

  test("selo atual de outro processo: não confirma", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-recebendo-propostas-atual"), {
        edital: { processo: "3/2026" },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      texto: "Recebendo propostas",
      motivo: "pagina_de_outro_processo",
    });
  });

  test("selo atual sem prova de identidade: não confirma", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-recebendo-propostas-atual"), {
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "identidade_nao_conferida",
    });
  });

  test("selo sem o limite para propostas: não confirma", () => {
    const html = pagina("pcp-recebendo-propostas-atual")
      .replace("Limite p/ Recebimento das Propostas", "Limite removido")
      .replace("<span>26/02/2027 às 08:59</span>", "");

    expect(
      faseNaOrigem.ler(PCP, html, {
        edital: { processo: "2/2026" },
        agora: ANTES,
      }),
    ).toMatchObject({
      estado: "nao_confirmado",
      texto: "Recebendo propostas",
      motivo: "formato_desconhecido",
    });
  });

  test("aguardando o início do recebimento: aceitando", () => {
    const lida = faseNaOrigem.ler(PCP, pagina("pcp-aguardando-recebimento"), {
      agora: ANTES,
    });

    expect(lida).toMatchObject({ estado: "aceitando", fase: "aberta" });
    expect(lida.texto).toBe("Aguardando início de recebimento de propostas");
    expect(lida.encerramento).toEqual(new Date("2026-12-07T15:00:00Z"));
  });

  test("pré-qualificação iniciada: aceitando", () => {
    const lida = faseNaOrigem.ler(
      PCP_SEM_WWW,
      pagina("pcp-pre-qualificacao-iniciada"),
      { agora: ANTES },
    );

    expect(lida).toMatchObject({ estado: "aceitando", fase: "aberta" });
    expect(lida.texto).toBe("Pré Qualificação Iniciada");
  });

  test.each([
    ["pcp-cancelado", "Cancelado"],
    ["pcp-processo-finalizado", "Processo Finalizado"],
    ["pcp-sessao-publica-iniciada", "Sessão pública iniciada"],
  ])("%s: não aceitando, com o texto da plataforma", (nome, texto) => {
    const lida = faseNaOrigem.ler(PCP, pagina(nome), { agora: ANTES });

    expect(lida).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto,
    });
  });

  test("credenciamento com a sessão pública iniciada: aceitando até o fim do credenciamento", () => {
    // No credenciamento, a sessão iniciada é o período de credenciar
    // (real, Jacareí, 20/11/2026).
    expect(
      faseNaOrigem.ler(
        PCP_SEM_WWW,
        pagina("pcp-credenciamento-sessao-iniciada"),
        { agora: ANTES },
      ),
    ).toEqual({
      estado: "aceitando",
      fase: "aberta",
      texto: "Sessão pública iniciada",
      encerramento: new Date("2026-11-24T23:00:00Z"),
      motivo: null,
    });
  });

  test("aguardando o início da sessão pública: o prazo das propostas acabou", () => {
    const html = pagina("pcp-recebendo-propostas").replace(
      "Recebendo propostas",
      "Aguardando Início da Sessão Pública",
    );

    expect(faseNaOrigem.ler(PCP, html, { agora: ANTES })).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
    });
  });

  test("suspenso antes da abertura: não aceitando, suspensa", () => {
    const html = pagina("pcp-recebendo-propostas").replace(
      "Recebendo propostas",
      "Suspenso - antes da abertura",
    );

    expect(faseNaOrigem.ler(PCP, html, { agora: ANTES })).toMatchObject({
      estado: "nao_aceitando",
      fase: "suspensa",
    });
  });

  test("processo finalizado: o limite de 2024 que a página mostra", () => {
    expect(
      faseNaOrigem.ler(PCP, pagina("pcp-processo-finalizado")).encerramento,
    ).toEqual(new Date("2024-07-15T14:50:00Z"));
  });
});

// Os números de cada fixture, como o PNCP publica (numeroCompra e
// processo). Em 44 de 44 editais conferidos em 22/11/2026, o processo do
// PNCP era igual ao AdmNumber da página.
const NA_BLL = {
  "bll-recepcao-de-propostas": { numero_compra: "040", processo: "176/2026" },
  "bll-homologado": { numero_compra: "PE 093/2025", processo: "0534/2025" },
  "bll-habilitacao": { numero_compra: "CE09/2026", processo: "089/2026" },
  "bll-suspenso": { numero_compra: "007", processo: "065/2026" },
};

function lerBll(nome, { link = BLL, html = pagina(nome), agora = ANTES } = {}) {
  return faseNaOrigem.ler(link, html, { edital: NA_BLL[nome], agora });
}

describe("BLL e BNC: a primeira plataforma com o mapa completo", () => {
  test("recepção de propostas: aceitando, com o fim do recebimento", () => {
    expect(lerBll("bll-recepcao-de-propostas")).toEqual({
      estado: "aceitando",
      fase: "aberta",
      texto: "RECEPÇÃO DE PROPOSTAS",
      encerramento: new Date("2027-11-23T15:00:00Z"),
      motivo: null,
    });
  });

  test("recepção de propostas com o fim do recebimento já passado: não aceitando", () => {
    expect(
      lerBll("bll-recepcao-de-propostas", {
        agora: new Date("2027-11-23T15:00:00Z"),
      }),
    ).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto: "RECEPÇÃO DE PROPOSTAS",
      motivo: "prazo_da_plataforma_passou",
    });
  });

  test("suspenso: não aceitando, suspensa", () => {
    expect(lerBll("bll-suspenso")).toMatchObject({
      estado: "nao_aceitando",
      fase: "suspensa",
      texto: "SUSPENSO",
    });
  });

  // Divergência: o PNCP dizia "Divulgada" e prazo no futuro.
  test.each([
    ["bll-homologado", "HOMOLOGADO", BNC],
    ["bll-habilitacao", "HABILITAÇÃO", BLL],
  ])("%s: não aceitando, encerrada", (nome, texto, link) => {
    expect(lerBll(nome, { link })).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto,
      motivo: null,
    });
  });

  test.each([
    "ANÁLISE DE PROPOSTAS",
    "EM DISPUTA",
    "AGUARDANDO DISPUTA",
    "JULGAMENTO",
    "EM RECURSO",
    "ADJUDICADO",
    "EM FINALIZAÇÃO",
    "FINALIZADO",
    "DESERTO",
    "FRACASSADO",
    "CANCELADO",
    "REVOGADO",
    "ANULADO",
  ])("%s: não aceitando, encerrada", (status) => {
    const html = pagina("bll-homologado").replace(
      'value="HOMOLOGADO"',
      `value="${status}"`,
    );

    expect(lerBll("bll-homologado", { html })).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto: status,
    });
  });

  test("entidades HTML no status: EM FINALIZA&#199;&#195;O", () => {
    const html = pagina("bll-homologado").replace(
      /value="HOMOLOGADO"/,
      'value="EM FINALIZA&#199;&#195;O"',
    );

    expect(lerBll("bll-homologado", { html })).toMatchObject({
      estado: "nao_aceitando",
      texto: "EM FINALIZAÇÃO",
    });
  });

  test("status fora da lista: não confirmado, com o texto guardado", () => {
    // Nem "parece encerrado": texto novo nunca vira confirmação.
    const html = pagina("bll-homologado").replace(
      'value="HOMOLOGADO"',
      'value="EM ANÁLISE DE AMOSTRAS"',
    );

    expect(lerBll("bll-homologado", { html })).toEqual({
      estado: "nao_confirmado",
      fase: "desconhecida",
      texto: "EM ANÁLISE DE AMOSTRAS",
      encerramento: new Date("2026-01-16T10:00:00Z"),
      motivo: "fase_desconhecida",
    });
  });

  describe("a página é deste edital?", () => {
    test("processo igual, com outra grafia: confere", () => {
      expect(
        faseNaOrigem.ler(BLL, pagina("bll-homologado"), {
          edital: { numero_compra: "93", processo: "534/2025 " },
          agora: ANTES,
        }),
      ).toMatchObject({ estado: "nao_aceitando" });
    });

    test("processo diferente: não confirmado, mesmo com o número da compra igual", () => {
      expect(
        faseNaOrigem.ler(BLL, pagina("bll-homologado"), {
          edital: { numero_compra: "PE 093/2025", processo: "0999/2025" },
          agora: ANTES,
        }),
      ).toMatchObject({
        estado: "nao_confirmado",
        texto: "HOMOLOGADO",
        motivo: "pagina_de_outro_processo",
      });
    });

    test("sem o processo no PNCP, o número da compra decide", () => {
      const ler = (numero) =>
        faseNaOrigem.ler(BLL, pagina("bll-recepcao-de-propostas"), {
          edital: { numero_compra: numero, processo: null },
          agora: ANTES,
        });

      expect(ler("0040").estado).toBe("aceitando");
      expect(ler("041")).toMatchObject({
        estado: "nao_confirmado",
        motivo: "pagina_de_outro_processo",
      });
    });

    test("sem número nenhum para comparar: não confirmado", () => {
      expect(
        faseNaOrigem.ler(BLL, pagina("bll-homologado"), { agora: ANTES }),
      ).toMatchObject({
        estado: "nao_confirmado",
        motivo: "identidade_nao_conferida",
      });
    });
  });
});

describe("o que não dá para ler não decide nada", () => {
  test("página sem a fase (mudou de formato, erro): não confirmado", () => {
    const vazia = {
      estado: "nao_confirmado",
      fase: "desconhecida",
      texto: null,
      encerramento: null,
      motivo: "formato_desconhecido",
    };

    expect(faseNaOrigem.ler(PCP, "<html><body>Erro 500</body></html>")).toEqual(
      vazia,
    );
    expect(
      faseNaOrigem.ler(BLL, "<html><body>Just a moment...</body></html>", {
        edital: NA_BLL["bll-homologado"],
      }),
    ).toEqual(vazia);
  });

  test("fase que o Shoyu ainda não conhece: não confirmado, mas guarda o texto", () => {
    const html = pagina("pcp-recebendo-propostas").replace(
      "Recebendo propostas",
      "Fase nova da plataforma",
    );

    expect(faseNaOrigem.ler(PCP, html)).toMatchObject({
      estado: "nao_confirmado",
      texto: "Fase nova da plataforma",
      motivo: "fase_desconhecida",
    });
  });
});

describe("plataforma sem integração", () => {
  test.each([
    [
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
      "Compras.gov.br",
    ],
    ["https://bll.org.br/Process/ProcessView?param1=x", "BLL Compras"],
    ["https://bnc.org.br/Process/ProcessView?param1=x", "BNC Compras"],
    ["https://www.gov.br/compras/edital/1", "gov.br"],
    ["https://licitanet.com.br/sessao/195943", "Licitanet"],
    ["https://app2.licitardigital.com.br/pesquisa/1", "Licitar Digital"],
    [
      "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
      "Licitações-e (BB)",
    ],
    [
      "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
      "Licitações-e (BB)",
    ],
    ["https://app2.ammlicita.org.br/pesquisa/21284", "AMM Licita"],
    ["https://www.compras.mg.gov.br/x", "compras.mg.gov.br"],
  ])("%s: não confirmado, sem integração (%s)", (link, nome) => {
    expect(faseNaOrigem.ler(link, "<html></html>")).toEqual({
      estado: "nao_confirmado",
      fase: "desconhecida",
      texto: null,
      encerramento: null,
      motivo: "sem_integracao",
      plataforma: nome,
    });
  });

  test("bll.org.br e bnc.org.br nunca são lidos mesmo com HTML da BLL", () => {
    for (const [link, nome] of [
      ["https://bll.org.br/Process/ProcessView?param1=x", "BLL Compras"],
      ["https://bnc.org.br/Process/ProcessView?param1=x", "BNC Compras"],
    ]) {
      expect(
        faseNaOrigem.ler(link, pagina("bll-homologado"), {
          edital: NA_BLL["bll-homologado"],
          agora: ANTES,
        }),
      ).toEqual({
        estado: "nao_confirmado",
        fase: "desconhecida",
        texto: null,
        encerramento: null,
        motivo: "sem_integracao",
        plataforma: nome,
      });
    }
  });

  test("sem link: não confirmado", () => {
    expect(faseNaOrigem.semIntegracao(null)).toMatchObject({
      estado: "nao_confirmado",
      motivo: "sem_link",
    });
    expect(faseNaOrigem.semIntegracao("  ")).toMatchObject({
      motivo: "sem_link",
    });
  });

  test("link inválido: não confirmado", () => {
    expect(
      faseNaOrigem.semIntegracao("portaldecompraspublicas.com.br/processos/1"),
    ).toMatchObject({ estado: "nao_confirmado", motivo: "link_invalido" });
  });

  test('plataforma lida: não é "sem integração"', () => {
    expect(faseNaOrigem.semIntegracao(BLL)).toBeNull();
  });

  test("todo motivo tem explicação em palavras", () => {
    const motivosEsperados = [
      "sem_link",
      "link_invalido",
      "sem_integracao",
      "formato_desconhecido",
      "fase_desconhecida",
      "pagina_de_outro_processo",
      "identidade_nao_conferida",
      "prazo_da_plataforma_passou",
      "timeout",
      "limite_de_consulta",
      "bloqueado",
      "link_indisponivel",
      "nao_conferido",
      "confirmacao_vencida",
      "republicado_no_pncp",
    ];

    for (const motivo of motivosEsperados) {
      expect(faseNaOrigem.explicar(motivo)).toEqual(expect.any(String));
    }
  });
});
