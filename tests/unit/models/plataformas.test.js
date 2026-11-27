const plataformas = require("../../../models/plataformas.js");
const faseNaOrigem = require("../../../models/fase-na-origem.js");
const participacao = require("../../../models/participacao.js");

// Tabela canônica de plataformas (issue #30): única fonte de identificador,
// nome, domínios, capacidade de Confirmação na origem, motivo explícito de
// Sem integração e instruções de participação.

// Contrato público do registro: o que identificar, nome e motivoSemIntegracao
// devolvem para cada domínio conhecido. A lista em si não é exportada.
const REGISTRO = [
  {
    id: "compras_gov",
    nome: "Compras.gov.br",
    dominios: [
      "comprasnet.gov.br",
      "compras.gov.br",
      "estaleiro.serpro.gov.br",
    ],
    integrada: false,
  },
  {
    id: "portal_de_compras_publicas",
    nome: "Portal de Compras Públicas",
    dominios: ["portaldecompraspublicas.com.br"],
    integrada: true,
  },
  {
    id: "bll",
    nome: "BLL Compras",
    dominios: ["bllcompras.com"],
    integrada: true,
  },
  {
    id: "bll_org",
    nome: "BLL Compras",
    dominios: ["bll.org.br"],
    integrada: false,
  },
  {
    id: "bnc",
    nome: "BNC Compras",
    dominios: ["bnccompras.com"],
    integrada: true,
  },
  {
    id: "bnc_org",
    nome: "BNC Compras",
    dominios: ["bnc.org.br"],
    integrada: false,
  },
  {
    id: "licitanet",
    nome: "Licitanet",
    dominios: ["licitanet.com.br"],
    integrada: false,
  },
  {
    id: "licitar_digital",
    nome: "Licitar Digital",
    dominios: ["licitardigital.com.br"],
    integrada: false,
  },
  {
    id: "bb_licitacoes",
    nome: "Licitações-e (BB)",
    dominios: ["licitacoes-e.bb.com.br", "licitacoes-e2.bb.com.br"],
    integrada: false,
  },
  {
    id: "banrisul",
    nome: "Pregão Banrisul",
    dominios: ["pregaobanrisul.com.br"],
    integrada: false,
  },
  {
    id: "amm_licita",
    nome: "AMM Licita",
    dominios: ["ammlicita.org.br"],
    integrada: false,
  },
  {
    id: "licita_mais_brasil",
    nome: "Licita Mais Brasil",
    dominios: ["licitamaisbrasil.com.br"],
    integrada: false,
  },
  {
    id: "compras_br",
    nome: "ComprasBR",
    dominios: ["comprasbr.com.br"],
    integrada: false,
  },
];

describe("registro canônico de plataformas", () => {
  test("todos os registros têm id único, nome, domínios válidos e motivo quando sem integração", () => {
    const ids = new Set();
    const dominios = new Set();

    for (const entrada of REGISTRO) {
      expect(entrada.id).toMatch(/^[a-z0-9_]+$/);
      expect(ids.has(entrada.id)).toBe(false);
      ids.add(entrada.id);

      expect(typeof entrada.nome).toBe("string");
      expect(entrada.nome.trim()).not.toBe("");
      expect(entrada.dominios.length).toBeGreaterThan(0);

      for (const dominio of entrada.dominios) {
        expect(dominio).toBe(dominio.toLowerCase());
        expect(dominios.has(dominio)).toBe(false);
        dominios.add(dominio);
      }

      const link = `https://${entrada.dominios[0]}/processo/1`;

      expect(plataformas.identificar(link)).toMatchObject({
        id: entrada.id,
        nome: entrada.nome,
        integrada: entrada.integrada,
      });
      expect(plataformas.nome(entrada.id)).toBe(entrada.nome);

      if (entrada.integrada) {
        expect(plataformas.identificarIntegrada(link)?.id).toBe(entrada.id);
        expect(plataformas.motivoSemIntegracao(entrada.id)).toBeNull();
      } else {
        expect(plataformas.identificarIntegrada(link)).toBeNull();
        expect(plataformas.motivoSemIntegracao(entrada.id)).toEqual(
          expect.any(String),
        );
        expect(plataformas.motivoSemIntegracao(entrada.id).trim()).not.toBe("");
      }
    }

    // Nenhum domínio registrado pode ser subdomínio de outro (evita ambiguidade).
    const todos = [...dominios];
    for (const a of todos) {
      for (const b of todos) {
        if (a !== b) {
          expect(plataformas.terminaEm(a, b)).toBe(false);
        }
      }
    }
  });

  test("apenas Portal de Compras Públicas, bllcompras.com e bnccompras.com são integradas", () => {
    const integradas = REGISTRO.filter((p) => p.integrada);

    expect(
      integradas.map(({ id, nome, dominios }) => ({ id, nome, dominios })),
    ).toEqual([
      {
        id: "portal_de_compras_publicas",
        nome: "Portal de Compras Públicas",
        dominios: ["portaldecompraspublicas.com.br"],
      },
      {
        id: "bll",
        nome: "BLL Compras",
        dominios: ["bllcompras.com"],
      },
      {
        id: "bnc",
        nome: "BNC Compras",
        dominios: ["bnccompras.com"],
      },
    ]);
  });

  test("toda plataforma integrada tem leitor em fase-na-origem", () => {
    for (const entrada of REGISTRO.filter((p) => p.integrada)) {
      for (const dominio of entrada.dominios) {
        const link = `https://${dominio}/processo/1`;

        expect(faseNaOrigem.plataforma(link)).toEqual({
          id: entrada.id,
          nome: entrada.nome,
        });
        expect(faseNaOrigem.semIntegracao(link)).toBeNull();
        // Sem o HTML esperado, cai em formato_desconhecido (não sem_integracao).
        expect(faseNaOrigem.ler(link, "<html></html>").motivo).toBe(
          "formato_desconhecido",
        );
      }
    }
  });
});

describe("tabela de classificação por URL", () => {
  const CASOS = [
    [
      "https://www.portaldecompraspublicas.com.br/processos/MG/1",
      "portal_de_compras_publicas",
      "Portal de Compras Públicas",
      true,
    ],
    [
      "https://portaldecompraspublicas.com.br/processos/1",
      "portal_de_compras_publicas",
      "Portal de Compras Públicas",
      true,
    ],
    [
      "https://bllcompras.com/Process/ProcessView?param1=x",
      "bll",
      "BLL Compras",
      true,
    ],
    [
      "https://www.bllcompras.com/Process/ProcessView?param1=x",
      "bll",
      "BLL Compras",
      true,
    ],
    [
      "https://bll.org.br/Process/ProcessView?param1=x",
      "bll_org",
      "BLL Compras",
      false,
    ],
    ["https://www.bll.org.br/editais/1", "bll_org", "BLL Compras", false],
    [
      "https://bnccompras.com/Process/ProcessView?param1=x",
      "bnc",
      "BNC Compras",
      true,
    ],
    [
      "https://bnc.org.br/Process/ProcessView?param1=x",
      "bnc_org",
      "BNC Compras",
      false,
    ],
    ["https://licitanet.com.br/sessao/195943", "licitanet", "Licitanet", false],
    [
      "https://portal.licitanet.com.br/sessao/1",
      "licitanet",
      "Licitanet",
      false,
    ],
    [
      "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
      "bb_licitacoes",
      "Licitações-e (BB)",
      false,
    ],
    [
      "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/2",
      "bb_licitacoes",
      "Licitações-e (BB)",
      false,
    ],
    [
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
      "compras_gov",
      "Compras.gov.br",
      false,
    ],
    [
      "https://www.comprasnet.gov.br:443/x",
      "compras_gov",
      "Compras.gov.br",
      false,
    ],
    [
      "  https://visitante@compras.gov.br/x  ",
      "compras_gov",
      "Compras.gov.br",
      false,
    ],
    [
      "https://app2.licitardigital.com.br/pesquisa/1",
      "licitar_digital",
      "Licitar Digital",
      false,
    ],
    [
      "https://pregaobanrisul.com.br/editais/1",
      "banrisul",
      "Pregão Banrisul",
      false,
    ],
    [
      "https://app2.ammlicita.org.br/pesquisa/21284",
      "amm_licita",
      "AMM Licita",
      false,
    ],
    [
      "https://licitamaisbrasil.com.br/detalhes-do-edital/x",
      "licita_mais_brasil",
      "Licita Mais Brasil",
      false,
    ],
    ["https://comprasbr.com.br/edital/1", "compras_br", "ComprasBR", false],
  ];

  test.each(CASOS)(
    "%s → id=%s, nome=%s, integrada=%s",
    (link, id, nome, integrada) => {
      const encontrada = plataformas.identificar(link);

      expect(encontrada).toMatchObject({ id, nome, integrada });
      expect(plataformas.ehIntegrada(id)).toBe(integrada);
      expect(plataformas.nome(id)).toBe(nome);

      if (integrada) {
        expect(plataformas.identificarIntegrada(link)?.id).toBe(id);
        expect(plataformas.motivoSemIntegracao(id)).toBeNull();
      } else {
        expect(plataformas.identificarIntegrada(link)).toBeNull();
        expect(plataformas.motivoSemIntegracao(id)).toEqual(expect.any(String));
      }

      // Coerência direta com participacao e fase-na-origem.
      const como = participacao.comoParticipar({
        modalidade_id: 6,
        link_sistema_origem: link,
        itens: [],
      });
      expect(como.plataforma.nome).toBe(nome);

      if (integrada) {
        expect(faseNaOrigem.plataforma(link)).toEqual({ id, nome });
        expect(faseNaOrigem.semIntegracao(link)).toBeNull();
      } else {
        expect(faseNaOrigem.plataforma(link)).toBeNull();
        expect(faseNaOrigem.semIntegracao(link)).toMatchObject({
          estado: "nao_confirmado",
          motivo: "sem_integracao",
          plataforma: nome,
        });
      }
    },
  );
});

describe("URLs parecidas, inválidas ou desconhecidas não casam indevidamente", () => {
  test.each([
    "https://bllcompras.com.evil.com/Process/1",
    "https://mybllcompras.com/Process/1",
    "https://evil.com/bllcompras.com",
    "https://evil.com/?next=https://bllcompras.com/x",
    "https://bllcompras.com:senha@evil.com/x",
    "https://bllcompras.com:8080@evil.com/x",
    "https://compras.gov.br.exemplo.com/x",
    "https://www.gov.br/compras/edital/1",
    "https://www.compras.mg.gov.br/x",
    "https://portaldecompraspublicas.com.br.golpe.com/processos/1",
    "bllcompras.com/Process/1",
    "ftp://bllcompras.com/Process/1",
    "CONFORME EDITAL",
    "",
    "   ",
    null,
  ])("não identifica: %p", (link) => {
    expect(plataformas.identificar(link)).toBeNull();
    expect(plataformas.identificarIntegrada(link)).toBeNull();
  });
});

describe("categorias sem plataforma e consultas SQL derivadas", () => {
  test("sem_link e outros têm nome e lacuna explícitos", () => {
    expect(plataformas.ehIntegrada("sem_link")).toBe(false);
    expect(plataformas.ehIntegrada("outros")).toBe(false);
    expect(plataformas.nome("sem_link")).toBe("Sem link");
    expect(plataformas.nome("outros")).toBe("Portais diversos");
    expect(plataformas.motivoSemIntegracao("sem_link")).toMatch(
      /não informa o link/i,
    );
    expect(plataformas.motivoSemIntegracao("outros")).toMatch(
      /Portais diversos sem integração/i,
    );
  });

  test("condicaoSqlIntegrada inclui apenas os 3 domínios integrados (sem bll.org.br nem bnc.org.br)", () => {
    const sql = plataformas.condicaoSqlIntegrada("editais.link_sistema_origem");

    expect(sql).toContain("portaldecompraspublicas\\.com\\.br");
    expect(sql).toContain("bllcompras\\.com");
    expect(sql).toContain("bnccompras\\.com");
    expect(sql).not.toContain("bll\\.org\\.br");
    expect(sql).not.toContain("bnc\\.org\\.br");
  });

  test("expressaoSqlDaPlataforma separa bll_org, bnc_org, licitanet e ambas variantes do BB", () => {
    const sql = plataformas.expressaoSqlDaPlataforma("link_sistema_origem");

    expect(sql).toContain("THEN 'bll'");
    expect(sql).toContain("THEN 'bll_org'");
    expect(sql).toContain("THEN 'bnc'");
    expect(sql).toContain("THEN 'bnc_org'");
    expect(sql).toContain("THEN 'licitanet'");
    expect(sql).toContain("licitacoes-e\\.bb\\.com\\.br");
    expect(sql).toContain("licitacoes-e2\\.bb\\.com\\.br");
    expect(sql).toContain("THEN 'bb_licitacoes'");
  });
});
