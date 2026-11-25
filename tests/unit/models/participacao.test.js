const participacao = require("../../../models/participacao.js");

// Um edital como o buscarPorId devolve, só com os campos que importam aqui.
function umEdital(campos = {}) {
  return {
    modalidade_id: 6,
    modalidade_nome: "Pregão - Eletrônico",
    modo_disputa_id: 1,
    modo_disputa_nome: "Aberto",
    link_sistema_origem: "https://bllcompras.com/Process/ProcessView?param1=x",
    srp: false,
    justificativa_presencial: null,
    itens: [],
    ...campos,
  };
}

function itens(...tipos) {
  return tipos.map((tipo, indice) => ({
    numero_item: indice + 1,
    tipo_beneficio: tipo,
  }));
}

describe("linkValido", () => {
  test.each([
    [
      "https://licitanet.com.br/sessao/129200",
      "https://licitanet.com.br/sessao/129200",
    ],
    ["http://comprasquixelo.com.br", "http://comprasquixelo.com.br"],
    // Sem o https://, mas com cara de endereço: completa.
    [
      "app2.ammlicita.org.br/pesquisa/21284",
      "https://app2.ammlicita.org.br/pesquisa/21284",
    ],
    ["  https://bnc.org.br  ", "https://bnc.org.br"],
    // Texto que não é endereço: o PNCP aceita qualquer coisa nesse campo.
    ["CONFORME EDITAL", null],
    ["CONFORME SECRETARIA REQUISITANTE", null],
    ["21461546000110-1-000051/2025", null],
    ["", null],
    [null, null],
    [undefined, null],
  ])("%p vira %p", (texto, link) => {
    expect(participacao.linkValido(texto)).toBe(link);
  });
});

describe("plataforma", () => {
  test.each([
    [
      "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1",
      "Compras.gov.br",
    ],
    ["https://bllcompras.com/Process/ProcessView?param1=x", "BLL Compras"],
    ["https://bll.org.br/Process/ProcessView?param1=x", "BLL Compras"],
    ["https://bnccompras.com/Process/ProcessView?param1=x", "BNC Compras"],
    ["https://bnc.org.br/Process/ProcessView?param1=x", "BNC Compras"],
    ["https://licitanet.com.br/sessao/1", "Licitanet"],
    ["https://portal.licitanet.com.br/x", "Licitanet"],
    [
      "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
      "Licitações-e (BB)",
    ],
    [
      "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/2",
      "Licitações-e (BB)",
    ],
    [
      "https://www.portaldecompraspublicas.com.br/processos/x",
      "Portal de Compras Públicas",
    ],
    ["https://app2.licitardigital.com.br/pesquisa/1", "Licitar Digital"],
    ["app2.ammlicita.org.br/pesquisa/21284", "AMM Licita"],
    [
      "https://licitamaisbrasil.com.br/detalhes-do-edital/x",
      "Licita Mais Brasil",
    ],
    ["https://comprasbr.com.br/edital/1", "ComprasBR"],
    ["https://pregaobanrisul.com.br/editais/1", "Pregão Banrisul"],
  ])("%p é %p", (link, nome) => {
    const { plataforma } = participacao.comoParticipar(
      umEdital({ link_sistema_origem: link }),
    );

    expect(plataforma.nome).toBe(nome);
    expect(plataforma.link).toBe(participacao.linkValido(link));
  });

  test("no Compras.gov.br, explica a conta gov.br e o SICAF", () => {
    const { plataforma } = participacao.comoParticipar(
      umEdital({
        link_sistema_origem:
          "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/x",
      }),
    );

    expect(plataforma.como).toMatch(/gov\.br/);
    expect(plataforma.como).toMatch(/SICAF/);
  });

  test("plataforma conhecida: cadastro de fornecedor nela", () => {
    const { plataforma } = participacao.comoParticipar(umEdital());

    expect(plataforma.como).toMatch(/cadastro de fornecedor na BLL Compras/);
  });

  test("bll.org.br e bnc.org.br preservam o nome amigável em como participar", () => {
    const bllOrg = participacao.comoParticipar(
      umEdital({ link_sistema_origem: "https://bll.org.br/editais/1" }),
    ).plataforma;
    const bncOrg = participacao.comoParticipar(
      umEdital({ link_sistema_origem: "https://bnc.org.br/editais/1" }),
    ).plataforma;

    expect(bllOrg.nome).toBe("BLL Compras");
    expect(bllOrg.como).toMatch(/cadastro de fornecedor na BLL Compras/);
    expect(bncOrg.nome).toBe("BNC Compras");
    expect(bncOrg.como).toMatch(/cadastro de fornecedor na BNC Compras/);
  });

  test("ambas as variantes do Licitações-e (BB) trazem o mesmo nome e instrução", () => {
    const v1 = participacao.comoParticipar(
      umEdital({
        link_sistema_origem:
          "https://licitacoes-e.bb.com.br/aop-inter-estatico/1",
      }),
    ).plataforma;
    const v2 = participacao.comoParticipar(
      umEdital({
        link_sistema_origem:
          "https://licitacoes-e2.bb.com.br/aop-inter-estatico/2",
      }),
    ).plataforma;

    expect(v1.nome).toBe("Licitações-e (BB)");
    expect(v2.nome).toBe("Licitações-e (BB)");
    expect(v1.como).toBe(v2.como);
    expect(v1.como).toMatch(/Licitações-e \(BB\)/);
  });

  test("site que não conhecemos: manda para o site, sem nome", () => {
    const { plataforma } = participacao.comoParticipar(
      umEdital({ link_sistema_origem: "http://comprasquixelo.com.br" }),
    );

    expect(plataforma).toEqual({
      nome: null,
      link: "http://comprasquixelo.com.br",
      como: expect.stringMatching(/site indicado pelo órgão/),
    });
  });

  test("o PNCP não é onde se envia a proposta", () => {
    const { plataforma } = participacao.comoParticipar(
      umEdital({
        link_sistema_origem: "https://pncp.gov.br/app/editais/1/2026/1",
      }),
    );

    expect(plataforma.nome).toBeNull();
    expect(plataforma.link).toBeNull();
  });

  test.each([[null], ["CONFORME EDITAL"]])(
    "sem link (%p): manda olhar o edital",
    (link) => {
      const { plataforma } = participacao.comoParticipar(
        umEdital({ link_sistema_origem: link }),
      );

      expect(plataforma).toEqual({
        nome: null,
        link: null,
        como: expect.stringMatching(/edital/),
      });
    },
  );

  test("modalidade presencial: a proposta é entregue no órgão", () => {
    const { plataforma } = participacao.comoParticipar(
      umEdital({
        modalidade_id: 7,
        modalidade_nome: "Pregão - Presencial",
        link_sistema_origem: null,
      }),
    );

    expect(plataforma.como).toMatch(/no órgão/);
  });
});

describe("modalidade", () => {
  test.each([
    [1, /órgão vende/],
    [3, /prêmio/],
    [4, /obras/],
    [5, /obras/],
    [6, /lances/],
    [7, /lances/],
    [8, /sem licitação/],
    [9, /sem disputa/],
    [10, /estudos/],
    [11, /licitações futuras/],
    [12, /não tem disputa de preço/i],
    [13, /órgão vende/],
    [15, /agricultura familiar/],
  ])("modalidade %p tem explicação", (id, explicacao) => {
    const { modalidade } = participacao.comoParticipar(
      umEdital({ modalidade_id: id, modalidade_nome: "nome do PNCP" }),
    );

    expect(modalidade.nome).toBe("nome do PNCP");
    expect(modalidade.explicacao).toMatch(explicacao);
  });

  test("modalidade desconhecida: só o nome", () => {
    const { modalidade } = participacao.comoParticipar(
      umEdital({ modalidade_id: 99, modalidade_nome: "Nova" }),
    );

    expect(modalidade).toEqual({ nome: "Nova", explicacao: null });
  });

  test.each([[1], [9], [10], [13]])(
    "modalidade %p em que não dá para vender ao órgão: avisa",
    (id) => {
      expect(
        participacao.comoParticipar(umEdital({ modalidade_id: id })).aviso,
      ).toEqual(expect.any(String));
    },
  );

  test("pregão: sem aviso", () => {
    expect(participacao.comoParticipar(umEdital()).aviso).toBeNull();
  });
});

describe("disputa", () => {
  test.each([
    [1, /lances/],
    [2, /sem lances/],
    [3, /lance final fechado/],
    [4, /período curto/],
    [6, /etapa de lances/],
  ])("modo %p tem explicação", (id, explicacao) => {
    const { disputa } = participacao.comoParticipar(
      umEdital({ modo_disputa_id: id, modo_disputa_nome: "nome do PNCP" }),
    );

    expect(disputa.nome).toBe("nome do PNCP");
    expect(disputa.explicacao).toMatch(explicacao);
  });

  test.each([[5], [null]])("modo %p (não se aplica): sem disputa", (id) => {
    expect(
      participacao.comoParticipar(umEdital({ modo_disputa_id: id })).disputa,
    ).toBeNull();
  });
});

describe("ME/EPP", () => {
  test("sem benefício: lista vazia", () => {
    expect(
      participacao.comoParticipar(umEdital({ itens: itens(4, 5, 4) })).me_epp,
    ).toEqual([]);
  });

  test("todos os itens exclusivos", () => {
    expect(
      participacao.comoParticipar(umEdital({ itens: itens(1, 1) })).me_epp,
    ).toEqual([
      "Todos os itens são exclusivos para ME e EPP (o MEI conta como ME).",
    ]);
  });

  test("parte exclusiva, cota e subcontratação", () => {
    expect(
      participacao.comoParticipar(umEdital({ itens: itens(1, 3, 3, 2, 4) }))
        .me_epp,
    ).toEqual([
      "1 de 5 itens é exclusivo para ME e EPP (o MEI conta como ME).",
      "2 itens têm cota reservada para ME e EPP.",
      "Em 1 item, quem vencer precisa subcontratar ME ou EPP.",
    ]);
  });

  test("plural", () => {
    expect(
      participacao.comoParticipar(umEdital({ itens: itens(1, 1, 4, 2, 2) }))
        .me_epp,
    ).toEqual([
      "2 de 5 itens são exclusivos para ME e EPP (o MEI conta como ME).",
      "Em 2 itens, quem vencer precisa subcontratar ME ou EPP.",
    ]);
  });
});

describe("registro de preços", () => {
  test("com registro de preços, explica que a compra é aos poucos", () => {
    expect(
      participacao.comoParticipar(umEdital({ srp: true })).registro_de_precos,
    ).toMatch(/não é obrigado a comprar toda a quantidade/);
  });

  test("sem registro de preços: null", () => {
    expect(
      participacao.comoParticipar(umEdital({ srp: false })).registro_de_precos,
    ).toBeNull();
  });
});

describe("presencial", () => {
  test("mostra a justificativa do órgão", () => {
    expect(
      participacao.comoParticipar(
        umEdital({ justificativa_presencial: "  Falta de internet  " }),
      ).presencial,
    ).toBe("Falta de internet");
  });

  test("sem justificativa: null", () => {
    expect(participacao.comoParticipar(umEdital()).presencial).toBeNull();
  });
});
