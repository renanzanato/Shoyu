const {
  avaliarElegibilidade,
  TEXTOS,
} = require("../../../models/elegibilidade.js");
const reais = require("../../fixtures/elegibilidade/compras-gov.json");

// Pregões reais do Compras.gov.br, como estavam no PNCP em 19/11/2026.
const RETIFICADO = reais["01674973000179-1-000039/2026"];
const REVOGACAO_CONFLITANTE = reais["05818935000101-1-000057/2026"];
const SUSPENSO = reais["00394494000136-1-000738/2026"];
const REVOGADO = reais["03273207000128-1-000035/2026"];
const ADIADO = reais["09283185000163-1-000033/2026"];

const AGORA = new Date("2026-11-19T15:00:00Z");

function avaliar(real, opcoes = {}) {
  return avaliarElegibilidade(real.edital, {
    agora: AGORA,
    avisos: real.arquivos,
    ...opcoes,
  });
}

// Um pregão do Compras.gov.br aberto, sem nenhum sinal.
const LIMPO = {
  edital: {
    ...RETIFICADO.edital,
    objeto_compra: "Aquisição de material de escritório",
    informacao_complementar: null,
  },
  arquivos: [],
};

function comTexto(texto) {
  return {
    edital: { ...LIMPO.edital, informacao_complementar: texto },
    arquivos: [],
  };
}

const LINK_PNCP = "https://pncp.gov.br/app/editais/01674973000179/2026/39";

describe("escopo da primeira entrega: pregão eletrônico no Compras.gov.br", () => {
  test("pregão eletrônico com link do Compras.gov.br: entra", () => {
    expect(avaliar(RETIFICADO)?.status).toBe("aberto");
    expect(
      avaliarElegibilidade(
        {
          ...LIMPO.edital,
          link_sistema_origem: "https://www.compras.gov.br/edital/1",
        },
        { agora: AGORA },
      )?.status,
    ).toBe("aberto");
    expect(
      avaliarElegibilidade(
        {
          ...LIMPO.edital,
          link_sistema_origem: "https://comprasnet.gov.br/edital/1",
        },
        { agora: AGORA },
      )?.status,
    ).toBe("aberto");
  });

  test("outro portal, outra modalidade ou sem link: fica como está (null)", () => {
    const outroPortal = {
      ...LIMPO.edital,
      link_sistema_origem: "https://www.portaldecompraspublicas.com.br/x",
    };
    const bllOrg = {
      ...LIMPO.edital,
      link_sistema_origem: "https://bll.org.br/x",
    };
    const parecido = {
      ...LIMPO.edital,
      link_sistema_origem: "https://compras.gov.br.exemplo.com/x",
    };
    const credenciamento = { ...LIMPO.edital, modalidade_id: 12 };
    const semLink = { ...LIMPO.edital, link_sistema_origem: null };

    for (const edital of [
      outroPortal,
      bllOrg,
      parecido,
      credenciamento,
      semLink,
    ]) {
      expect(avaliarElegibilidade(edital, { agora: AGORA })).toBeNull();
    }
  });
});

describe("aberto para nova proposta", () => {
  test("recebendo propostas iniciais e nenhuma restrição: o motivo, a fonte e o prazo", () => {
    expect(avaliar(LIMPO)).toEqual({
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo:
        "O PNCP informa que o recebimento de propostas vai até 04/12/2026 às 10:30 (horário de Brasília).",
      fonte: { nome: "PNCP", link: LINK_PNCP },
      trecho: null,
      portal: RETIFICADO.edital.link_sistema_origem,
    });
  });

  test("retificação real: o edital retificado veio antes da última atualização do prazo no PNCP", () => {
    const resultado = avaliar(RETIFICADO);

    expect(resultado.status).toBe("aberto");
    expect(resultado.motivo).toMatch(/04\/12\/2026 às 10:30/);
    expect(resultado.motivo).toMatch(/retific/i);
    expect(resultado.trecho).toBe(
      "EDITAL E ANEXOS - PE 045-2026 - Retificado.pdf",
    );
  });
});

describe("prazo de nova proposta encerrado", () => {
  test("o prazo do PNCP já passou", () => {
    const resultado = avaliar(LIMPO, {
      agora: new Date("2026-12-04T13:31:00Z"),
    });

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.texto).toBe("Prazo de nova proposta encerrado");
    expect(resultado.motivo).toMatch(/terminou em 04\/12\/2026 às 10:30/);
    expect(resultado.fonte).toEqual({ nome: "PNCP", link: LINK_PNCP });
  });

  test("no minuto do fim do prazo ainda está aberto", () => {
    expect(
      avaliar(LIMPO, { agora: new Date("2026-12-04T13:30:00Z") }).status,
    ).toBe("aberto");
  });

  test("revogada no PNCP (real), mesmo com o prazo no futuro", () => {
    const resultado = avaliar(REVOGADO);

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/revogada/i);
    expect(resultado.trecho).toBe(
      "aviso de licitacao pregao 15-2026 - REVOGACAO.docx",
    );
  });

  test("anulada no PNCP", () => {
    const resultado = avaliar({
      edital: {
        ...LIMPO.edital,
        situacao_compra_id: 3,
        situacao_compra_nome: "Anulada",
      },
      arquivos: [],
    });

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/anulada/i);
  });
});

// O Shoyu só mostra como aberto o que consegue garantir. Ele nunca manda a
// pessoa conferir no portal: o que não dá para garantir sai do feed.
describe("suspensa", () => {
  test("suspensa no PNCP (real): sai, com o motivo e o aviso", () => {
    const resultado = avaliar(SUSPENSO);

    expect(resultado.status).toBe("suspensa");
    expect(resultado.texto).toBe("Licitação suspensa");
    expect(resultado.motivo).toMatch(/suspensa/i);
    expect(resultado.motivo).not.toMatch(/portal/i);
    expect(resultado.trecho).toBe("Publicacao - EBC - Suspensao 03.doc.pdf");
  });

  test("suspensa com aviso de adiamento (real)", () => {
    const resultado = avaliar(ADIADO);

    expect(resultado.status).toBe("suspensa");
    expect(resultado.trecho).toBe("Aviso de adiamento  motobombas.pdf");
  });

  test("aviso de suspensão depois da última atualização do prazo no PNCP: suspensa", () => {
    const aviso = {
      titulo: "AVISO DE SUSPENSAO PE 45-2026.pdf",
      url: "https://pncp.gov.br/aviso",
      data_publicacao_pncp: "2026-11-18T12:00:00.000Z",
    };

    const resultado = avaliar({ edital: LIMPO.edital, arquivos: [aviso] });

    expect(resultado.status).toBe("suspensa");
    expect(resultado.motivo).toMatch(/18\/11\/2026/);
    expect(resultado.fonte).toEqual({
      nome: "Aviso publicado no PNCP em 18/11/2026",
      link: "https://pncp.gov.br/aviso",
    });
  });
});

describe("não confirmado como aberto: sai do feed", () => {
  test("fontes conflitantes (real): o PNCP diz divulgada, mas há aviso de revogação", () => {
    const resultado = avaliar(REVOGACAO_CONFLITANTE, {
      agora: new Date("2026-11-24T15:00:00Z"),
    });

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/revogação/i);
    expect(resultado.trecho).toBe(
      "Aviso de Revogacao do Pregao 90013-2026 e Compras GOV n. 47-2026.pdf",
    );
    expect(resultado.fonte).toEqual({
      nome: "Aviso publicado no PNCP em 07/10/2026",
      link: REVOGACAO_CONFLITANTE.arquivos[1].url,
    });
  });

  test("aviso de reabertura depois da última atualização do prazo no PNCP: o prazo do PNCP não vale", () => {
    const aviso = {
      titulo: "Aviso de reabertura do pregão 45-2026",
      url: "https://pncp.gov.br/aviso",
      data_publicacao_pncp: "2026-11-18T12:00:00.000Z",
    };

    const resultado = avaliar({ edital: LIMPO.edital, arquivos: [aviso] });

    expect(resultado.status).toBe("nao_confirmado");
    expect(resultado.texto).toBe("Não confirmado como aberto");
    expect(resultado.motivo).toMatch(/reabertura/i);
    expect(resultado.motivo).toMatch(/18\/11\/2026/);
    expect(resultado.motivo).not.toMatch(/confira|confirme/i);
    expect(resultado.trecho).toBe("Aviso de reabertura do pregão 45-2026");
  });

  test("aviso de suspensão antes de o PNCP ganhar um prazo novo: foi reaberto", () => {
    const aviso = {
      titulo: "AVISO-DE-SUSPENSAO-PE-045-2026.pdf",
      url: "https://pncp.gov.br/aviso",
      data_publicacao_pncp: "2026-08-03T12:50:44.000Z",
    };

    const resultado = avaliar({ edital: LIMPO.edital, arquivos: [aviso] });

    expect(resultado.status).toBe("aberto");
    expect(resultado.motivo).toMatch(/04\/12\/2026/);
  });

  test("credenciamento sem prazo: fica aberto por tempo indeterminado, segue", () => {
    expect(
      avaliarElegibilidade(
        {
          ...LIMPO.edital,
          link_sistema_origem: "https://www.portaldecompraspublicas.com.br/x",
          modalidade_id: 12,
          data_encerramento_proposta: null,
        },
        { agora: AGORA },
      ),
    ).toBeNull();
  });

  test("pregão sem prazo no PNCP", () => {
    const resultado = avaliar({
      edital: { ...LIMPO.edital, data_encerramento_proposta: null },
      arquivos: [],
    });

    expect(resultado.status).toBe("nao_confirmado");
    expect(resultado.motivo).toMatch(/não informa o prazo/);
  });

  test("“pré-análise”, sozinha, não diz em que etapa está", () => {
    const resultado = avaliar(
      comTexto("Sessão de pré-análise das propostas em 25/11."),
    );

    expect(resultado.status).toBe("nao_confirmado");
    expect(resultado.motivo).toMatch(/pré-análise/);
    expect(resultado.motivo).not.toMatch(/confira|confirme/i);
    expect(resultado.trecho).toBe(
      "Sessão de pré-análise das propostas em 25/11.",
    );
  });
});

describe("restrito a convocados", () => {
  test.each([
    "Prazo para envio da proposta ajustada pelo licitante convocado: 25/11/2026.",
    "Envio de documentos somente pelas empresas convocadas pelo pregoeiro.",
    "Proposta readequada ao lance vencedor até 25/11.",
  ])("%s", (texto) => {
    const resultado = avaliar(comTexto(texto));

    expect(resultado.status).toBe("restrito_a_convocados");
    expect(resultado.texto).toBe("Restrito a convocados");
    expect(resultado.trecho).toBe(texto);
  });

  test("“convocação de interessados” (credenciamento) não é restrição", () => {
    expect(
      avaliar(comTexto("Convocação de interessados em prestar serviços."))
        .status,
    ).toBe("aberto");
  });

  test("o trecho é só a frase, não o texto inteiro", () => {
    const resultado = avaliar(
      comTexto(
        "Edital publicado em 01/11. Proposta ajustada somente pelo licitante convocado. Dúvidas pelo e-mail.",
      ),
    );

    expect(resultado.trecho).toBe(
      "Proposta ajustada somente pelo licitante convocado.",
    );
  });
});

describe("pré-qualificação", () => {
  const EXIGE = comTexto(
    "Participam somente as empresas pré-qualificadas no Edital de Pré-Qualificação 01/2026.",
  );

  test("exige pré-qualificação e a empresa não confirmou: a confirmar", () => {
    const resultado = avaliar(EXIGE);

    expect(resultado.status).toBe("pre_qualificacao_a_confirmar");
    expect(resultado.texto).toBe("Pré-qualificação a confirmar");
    expect(resultado.trecho).toMatch(/pré-qualificadas/);
  });

  test("só depois da confirmação vira aberto para nova proposta", () => {
    const resultado = avaliar(EXIGE, { preQualificacaoConfirmada: true });

    expect(resultado.status).toBe("aberto");
    expect(resultado.motivo).toMatch(/pré-qualificação confirmada/i);
  });

  test("prazo de convocados vence a pré-qualificação confirmada", () => {
    const resultado = avaliar(
      comTexto(
        "Empresas pré-qualificadas. Proposta ajustada somente pelo licitante convocado.",
      ),
      { preQualificacaoConfirmada: true },
    );

    expect(resultado.status).toBe("restrito_a_convocados");
  });
});

// Pregões reais que o PNCP ainda listava com proposta aberta em 19/11/2026:
// abertos em 2024, com o fim do prazo digitado em 2027 e todos os itens já
// com resultado. Os dois estão fora do Compras.gov.br.
const disputados = require("../../fixtures/elegibilidade/ja-disputados.json");
const HOMOLOGADO = disputados["18094839000100-1-000040/2024"];
const COM_RESULTADO_EM_ANDAMENTO = disputados["09067562000127-1-000039/2024"];

// O edital como a lista o entrega: com a conta dos itens que têm resultado.
function comItens({ edital, itens }) {
  return {
    ...edital,
    itens_com_resultado: itens.filter((i) => i.tem_resultado).length,
  };
}

const OUTRO_PORTAL = {
  ...LIMPO.edital,
  link_sistema_origem: "https://www.portaldecompraspublicas.com.br/x",
};

describe("em qualquer portal: o que impede uma proposta nova", () => {
  test("todos os itens homologados no PNCP (real): prazo encerrado, mesmo com o prazo em 2027", () => {
    const resultado = avaliarElegibilidade(comItens(HOMOLOGADO), {
      agora: AGORA,
    });

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toBe(
      "O PNCP já tem resultado para 50 itens desta licitação: a disputa já aconteceu.",
    );
    expect(resultado.fonte).toEqual({
      nome: "PNCP",
      link: "https://pncp.gov.br/app/editais/18094839000100/2024/40",
    });
  });

  test("itens com resultado e ainda “em andamento” (real): também encerrado", () => {
    const resultado = avaliarElegibilidade(
      comItens(COM_RESULTADO_EM_ANDAMENTO),
      { agora: AGORA },
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/resultado para 10 itens/);
  });

  test("um item só com resultado já basta", () => {
    const resultado = avaliarElegibilidade(
      { ...OUTRO_PORTAL, itens_com_resultado: 1 },
      { agora: AGORA },
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/resultado para 1 item desta/);
  });

  test("no Compras.gov.br, item com resultado também encerra", () => {
    expect(
      avaliarElegibilidade(
        { ...LIMPO.edital, itens_com_resultado: 3 },
        { agora: AGORA },
      ).status,
    ).toBe("prazo_encerrado");
  });

  test("revogada ou anulada em outro portal: prazo encerrado", () => {
    for (const situacao of [2, 3]) {
      expect(
        avaliarElegibilidade(
          { ...OUTRO_PORTAL, situacao_compra_id: situacao },
          { agora: AGORA },
        ).status,
      ).toBe("prazo_encerrado");
    }
  });

  test("suspensa em outro portal: suspensa", () => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, situacao_compra_id: 4 },
        { agora: AGORA },
      ).status,
    ).toBe("suspensa");
  });

  test("nenhum item em andamento (todos cancelados, desertos ou fracassados): encerrado", () => {
    const resultado = avaliarElegibilidade(
      { ...OUTRO_PORTAL, total_itens: 70, itens_em_andamento: 0 },
      { agora: AGORA },
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toBe(
      "Nenhum dos 70 itens desta licitação está em andamento no PNCP: foram cancelados, desertos ou fracassados.",
    );
  });

  test("um item em andamento já basta para seguir", () => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, total_itens: 20, itens_em_andamento: 1 },
        { agora: AGORA },
      ),
    ).toBeNull();
  });

  test("sem a conta dos itens (ou sem itens no PNCP): não decide por eles", () => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, total_itens: 0, itens_em_andamento: 0 },
        { agora: AGORA },
      ),
    ).toBeNull();
    expect(avaliarElegibilidade(OUTRO_PORTAL, { agora: AGORA })).toBeNull();
  });

  test("prazo vencido em outro portal: prazo encerrado", () => {
    expect(
      avaliarElegibilidade(OUTRO_PORTAL, {
        agora: new Date("2026-12-04T13:31:00Z"),
      }).status,
    ).toBe("prazo_encerrado");
  });

  test("prazo de proposta de 9 meses ou mais num pregão (real, 2024 a 2027): não confirmado", () => {
    const resultado = avaliarElegibilidade(
      { ...HOMOLOGADO.edital, itens_com_resultado: 0 },
      { agora: AGORA },
    );

    expect(resultado.status).toBe("nao_confirmado");
    expect(resultado.motivo).toBe(
      "O PNCP diz que as propostas são recebidas de 02/07/2024 a 16/07/2027. Nenhuma licitação desta modalidade fica 9 meses ou mais recebendo propostas: a data está errada no PNCP.",
    );
  });

  test.each([
    ["pregão eletrônico", 6],
    ["concorrência eletrônica", 4],
    ["dispensa", 8],
    ["leilão eletrônico", 1],
    ["concurso", 3],
  ])("%s com 1 ano de prazo: não confirmado", (_, modalidade) => {
    expect(
      avaliarElegibilidade(
        {
          ...OUTRO_PORTAL,
          modalidade_id: modalidade,
          data_abertura_proposta: "2026-06-08T14:00:00.000Z",
          data_encerramento_proposta: "2027-06-08T14:00:00.000Z",
        },
        { agora: AGORA },
      ).status,
    ).toBe("nao_confirmado");
  });

  test("aberto há quase 8 meses, reaberto até a semana que vem (Pelotas, real): segue", () => {
    // A origem confirmou "Recebendo propostas" em 19/11/2026: a abertura
    // antiga sozinha não diz nada.
    expect(
      avaliarElegibilidade(
        {
          ...OUTRO_PORTAL,
          data_abertura_proposta: "2026-04-01T11:00:00.000Z",
          data_encerramento_proposta: "2026-11-25T11:30:00.000Z",
        },
        { agora: AGORA },
      ),
    ).toBeNull();
  });

  test.each([
    ["pré-qualificação", 11],
    ["manifestação de interesse", 10],
    ["inexigibilidade", 9],
  ])("%s pode ficar aberta por anos: segue", (_, modalidade) => {
    expect(
      avaliarElegibilidade(
        {
          ...OUTRO_PORTAL,
          modalidade_id: modalidade,
          data_abertura_proposta: "2025-01-10T12:00:00.000Z",
        },
        { agora: AGORA },
      ),
    ).toBeNull();
  });

  test("recebendo propostas há menos de 6 meses (aberto em 10/08/2026): aberto", () => {
    const resultado = avaliar({
      edital: { ...ADIADO.edital, situacao_compra_id: 1 },
      arquivos: [],
    });

    expect(resultado.status).toBe("aberto");
  });

  test("credenciamento fica aberto por anos de verdade: segue sem decisão", () => {
    const credenciamento = {
      ...OUTRO_PORTAL,
      modalidade_id: 12,
      data_abertura_proposta: "2023-01-10T12:00:00.000Z",
    };

    expect(avaliarElegibilidade(credenciamento, { agora: AGORA })).toBeNull();
  });

  test("credenciamento com itens homologados: segue aberto", () => {
    // O órgão credencia enquanto o edital segue aberto: cada credenciado
    // vira um resultado no PNCP.
    expect(
      avaliarElegibilidade(
        {
          ...OUTRO_PORTAL,
          modalidade_id: 12,
          itens_com_resultado: 2,
          total_itens: 2,
          itens_em_andamento: 0,
        },
        { agora: AGORA },
      ),
    ).toBeNull();
  });

  test("credenciamento com todos os itens cancelados: encerrado", () => {
    expect(
      avaliarElegibilidade(
        {
          ...OUTRO_PORTAL,
          modalidade_id: 12,
          itens_com_resultado: 0,
          total_itens: 3,
          itens_em_andamento: 0,
        },
        { agora: AGORA },
      ).status,
    ).toBe("prazo_encerrado");
  });

  test("outro portal sem nenhum desses sinais: segue sem decisão (null)", () => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, itens_com_resultado: 0 },
        { agora: AGORA },
      ),
    ).toBeNull();
  });
});

test("os textos de cada situação", () => {
  expect(TEXTOS).toEqual({
    aberto: "Aberto para nova proposta",
    pre_qualificacao_a_confirmar: "Pré-qualificação a confirmar",
    restrito_a_convocados: "Restrito a convocados",
    prazo_encerrado: "Prazo de nova proposta encerrado",
    suspensa: "Licitação suspensa",
    nao_confirmado: "Não confirmado como aberto",
  });
});

test("nenhuma decisão manda a pessoa conferir no portal", () => {
  const casos = [
    SUSPENSO,
    ADIADO,
    REVOGACAO_CONFLITANTE,
    comTexto("Sessão de pré-análise das propostas em 25/11."),
    {
      edital: { ...LIMPO.edital, data_encerramento_proposta: null },
      arquivos: [],
    },
    { edital: { ...HOMOLOGADO.edital, itens_com_resultado: 0 }, arquivos: [] },
  ];

  for (const caso of casos) {
    const resultado = avaliar(caso);

    expect(resultado.status).not.toBe("confirmar_no_portal");
    expect(resultado.motivo).not.toMatch(/confira|confirme|no portal/i);
  }
});

test("não mexe no edital nem nos avisos", () => {
  const copia = structuredClone(REVOGACAO_CONFLITANTE);

  avaliar(REVOGACAO_CONFLITANTE);

  expect(REVOGACAO_CONFLITANTE).toEqual(copia);
});

// O estado na plataforma de origem (models/confirmacao-na-origem.js). A
// confirmação que vale pesa mais que o PNCP, que atrasa; só não desfaz o
// que o próprio PNCP já diz que fechou. "nao_confirmado" não decide nada.
describe("com a fase na plataforma de origem", () => {
  const PORTAL =
    "https://www.portaldecompraspublicas.com.br/processos/RS/Pelotas-54/PMP-014-2026-2026-468231";
  const EDITAL = { ...OUTRO_PORTAL, link_sistema_origem: PORTAL };

  const ESTADO_DA_FASE = {
    aberta: "aceitando",
    encerrada: "nao_aceitando",
    suspensa: "nao_aceitando",
    desconhecida: "nao_confirmado",
  };

  function naOrigem(campos = {}) {
    const fase = campos.fase ?? "aberta";

    return {
      estado: ESTADO_DA_FASE[fase],
      fase,
      texto: "Recebendo propostas",
      encerramento: "2026-12-04T13:30:00.000Z",
      fonte: { nome: "Portal de Compras Públicas", link: PORTAL },
      confirmadoEm: new Date("2026-11-19T14:10:00.000Z"),
      validoAte: new Date("2026-11-19T17:10:00.000Z"),
      motivo: null,
      explicacao: null,
      plataforma: "Portal de Compras Públicas",
      ...campos,
    };
  }

  function avaliarComOrigem(edital, origem, opcoes = {}) {
    return avaliarElegibilidade(edital, { agora: AGORA, origem, ...opcoes });
  }

  test("aberta na origem: aberto, com a plataforma como fonte", () => {
    expect(avaliarComOrigem(EDITAL, naOrigem())).toEqual({
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo:
        "No Portal de Compras Públicas, a fase é “Recebendo propostas”, com propostas até 04/12/2026 às 10:30 (horário de Brasília). Confirmado em 19/11/2026 às 11:10.",
      fonte: { nome: "Portal de Compras Públicas", link: PORTAL },
      trecho: "Recebendo propostas",
      portal: PORTAL,
      origem: {
        estado: "aceitando",
        descricao:
          "Confirmado no Portal de Compras Públicas em 19/11/2026 às 11:10: “Recebendo propostas”, recebendo propostas.",
        fonte: { nome: "Portal de Compras Públicas", link: PORTAL },
        confirmadoEm: new Date("2026-11-19T14:10:00.000Z"),
        motivo: null,
      },
    });
  });

  test("encerrada na origem (cancelado, homologado...) com o PNCP dizendo divulgada: encerrado", () => {
    const resultado = avaliarComOrigem(
      EDITAL,
      naOrigem({ fase: "encerrada", texto: "Cancelado" }),
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toBe(
      "No Portal de Compras Públicas, a fase é “Cancelado”: não recebe mais propostas. Confirmado em 19/11/2026 às 11:10.",
    );
    expect(resultado.fonte).toEqual({
      nome: "Portal de Compras Públicas",
      link: PORTAL,
    });
  });

  test("suspensa na origem: suspensa", () => {
    const resultado = avaliarComOrigem(
      EDITAL,
      naOrigem({ fase: "suspensa", texto: "SUSPENSO" }),
    );

    expect(resultado.status).toBe("suspensa");
    expect(resultado.motivo).toMatch(/“SUSPENSO”/);
  });

  test("aberta, mas o prazo da origem já passou: encerrado", () => {
    const resultado = avaliarComOrigem(
      EDITAL,
      naOrigem({ encerramento: "2026-11-19T13:00:00.000Z" }),
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toMatch(/19\/11\/2026 às 10:00/);
  });

  test("prazo diferente no PNCP (caso F, Bahia): vale o da origem, e o motivo diz os dois", () => {
    const resultado = avaliarComOrigem(
      { ...EDITAL, data_encerramento_proposta: "2026-11-25T11:59:00.000Z" },
      naOrigem({ encerramento: "2026-11-27T12:00:00.000Z" }),
    );

    expect(resultado.status).toBe("aberto");
    expect(resultado.motivo).toMatch(/até 27\/11\/2026 às 09:00/);
    expect(resultado.motivo).toMatch(
      /O PNCP diz 25\/11\/2026 às 08:59; vale o prazo da plataforma\./,
    );
  });

  test("o prazo do PNCP passou, mas a origem segue recebendo: aberto", () => {
    expect(
      avaliarComOrigem(
        { ...EDITAL, data_encerramento_proposta: "2026-11-18T12:00:00.000Z" },
        naOrigem(),
      ).status,
    ).toBe("aberto");
  });

  test("prazo impossível no PNCP, mas a origem confirma que recebe: aberto", () => {
    expect(
      avaliarComOrigem(
        { ...HOMOLOGADO.edital, link_sistema_origem: PORTAL },
        naOrigem(),
      ).status,
    ).toBe("aberto");
  });

  test("aberta na origem sem prazo: aberto, sem inventar data", () => {
    const resultado = avaliarComOrigem(
      EDITAL,
      naOrigem({ encerramento: null }),
    );

    expect(resultado.status).toBe("aberto");
    expect(resultado.motivo).toBe(
      "No Portal de Compras Públicas, a fase é “Recebendo propostas”. Confirmado em 19/11/2026 às 11:10.",
    );
  });

  test("o que o PNCP já fechou continua fechado, mesmo aberta na origem", () => {
    for (const fechado of [
      { situacao_compra_id: 2 },
      { situacao_compra_id: 4 },
      { itens_com_resultado: 1 },
      { total_itens: 3, itens_em_andamento: 0 },
    ]) {
      expect(
        avaliarComOrigem({ ...EDITAL, ...fechado }, naOrigem()).status,
      ).not.toBe("aberto");
    }
  });

  test("não confirmado na origem: decide só pelo PNCP", () => {
    expect(
      avaliarComOrigem(
        EDITAL,
        naOrigem({
          fase: "desconhecida",
          texto: null,
          encerramento: null,
          fonte: null,
          confirmadoEm: null,
          motivo: "timeout",
          explicacao: "a plataforma não respondeu a tempo",
        }),
      ),
    ).toBeNull();
  });

  test("a recepção aparece, mas o prazo da plataforma já passou: encerrado, com o prazo", () => {
    const resultado = avaliarComOrigem(
      EDITAL,
      naOrigem({
        estado: "nao_aceitando",
        fase: "encerrada",
        texto: "RECEPÇÃO DE PROPOSTAS",
        encerramento: "2026-11-19T13:00:00.000Z",
        motivo: "prazo_da_plataforma_passou",
      }),
    );

    expect(resultado.status).toBe("prazo_encerrado");
    expect(resultado.motivo).toBe(
      "No Portal de Compras Públicas, a fase é “RECEPÇÃO DE PROPOSTAS”, mas o recebimento de propostas terminou em 19/11/2026 às 10:00 (horário de Brasília). Confirmado em 19/11/2026 às 11:10.",
    );
  });

  test("não aceitando na origem tira o edital mesmo com o prazo do PNCP no futuro", () => {
    const resultado = avaliarComOrigem(
      { ...EDITAL, data_encerramento_proposta: "2027-05-20T03:00:00.000Z" },
      naOrigem({ fase: "encerrada", texto: "HOMOLOGADO" }),
    );

    expect(resultado).toMatchObject({
      status: "prazo_encerrado",
      fonte: { nome: "Portal de Compras Públicas", link: PORTAL },
      trecho: "HOMOLOGADO",
    });
  });

  describe("o não confirmado nunca aparece como confirmado", () => {
    const NAO_CONFIRMADO = {
      estado: "nao_confirmado",
      fase: "desconhecida",
      texto: null,
      encerramento: null,
      fonte: null,
      confirmadoEm: null,
      validoAte: null,
      motivo: "sem_integracao",
      explicacao: "o Shoyu ainda não lê a fase nesta plataforma",
      plataforma: "Compras.gov.br",
    };

    test("decisão pelo PNCP leva a origem não confirmada, com o motivo", () => {
      const resultado = avaliarComOrigem(
        { ...EDITAL, situacao_compra_id: 4 },
        NAO_CONFIRMADO,
      );

      expect(resultado.fonte.nome).toBe("PNCP");
      expect(resultado.origem).toEqual({
        estado: "nao_confirmado",
        descricao:
          "Fase na plataforma de origem não confirmada (Compras.gov.br): o Shoyu ainda não lê a fase nesta plataforma.",
        fonte: null,
        confirmadoEm: null,
        motivo: "sem_integracao",
      });
    });

    test.each(["timeout", "confirmacao_vencida", "fase_desconhecida"])(
      "%s: nunca vira aberto com a plataforma como fonte",
      (motivo) => {
        const resultado = avaliarComOrigem(
          { ...EDITAL, data_encerramento_proposta: "2026-11-18T12:00:00.000Z" },
          { ...NAO_CONFIRMADO, motivo, plataforma: "BLL Compras" },
        );

        expect(resultado.status).not.toBe("aberto");
        expect(resultado.fonte.nome).toBe("PNCP");
      },
    );
  });
});

// Contrato ou ata de registro de preço que o PNCP liga à compra
// (numeroControlePncpCompra; tabela atos_da_compra): a disputa já
// aconteceu, mesmo que a compra siga "divulgada" e os itens sem resultado.
describe("com contrato ou ata da compra no PNCP", () => {
  // O pregão do Pará da amostra de 19/11/2026: contrato assinado, itens
  // "em andamento".
  const CONTRATO = {
    tipo: "contrato",
    numero_controle_pncp: "05054937000163-2-000020/2026",
    data_assinatura: "2026-06-08",
    fornecedor: "MI. MONTREAL INFORMATICA S.A",
  };
  const ATA = {
    tipo: "ata",
    numero_controle_pncp: "45786159000111-1-000008/2024-000001",
    data_assinatura: "2025-04-03",
    fornecedor: null,
  };

  test("contrato assinado: encerrado, com o contrato como fonte", () => {
    const resultado = avaliarElegibilidade(
      { ...OUTRO_PORTAL, ato_da_compra: CONTRATO },
      { agora: AGORA },
    );

    expect(resultado).toMatchObject({
      status: "prazo_encerrado",
      motivo:
        "O PNCP já tem o contrato desta licitação, assinado em 08/06/2026 com MI. MONTREAL INFORMATICA S.A: a disputa já aconteceu.",
      fonte: {
        nome: "Contrato no PNCP",
        link: "https://pncp.gov.br/app/contratos/05054937000163/2026/20",
      },
    });
  });

  test("ata de registro de preço assinada: encerrado", () => {
    const resultado = avaliarElegibilidade(
      { ...OUTRO_PORTAL, ato_da_compra: ATA },
      { agora: AGORA },
    );

    expect(resultado).toMatchObject({
      status: "prazo_encerrado",
      motivo:
        "O PNCP já tem a ata de registro de preço desta licitação, assinada em 03/04/2025: a disputa já aconteceu.",
      fonte: {
        nome: "Ata no PNCP",
        link: "https://pncp.gov.br/app/atas/45786159000111/2024/8/1",
      },
    });
  });

  test("nem a origem aberta desfaz", () => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, ato_da_compra: CONTRATO },
        {
          agora: AGORA,
          origem: {
            estado: "aceitando",
            fase: "aberta",
            texto: "RECEPÇÃO DE PROPOSTAS",
            encerramento: "2026-12-04T13:30:00.000Z",
            fonte: { nome: "BLL Compras", link: "https://bllcompras.com/x" },
            confirmadoEm: new Date("2026-11-19T14:10:00.000Z"),
            motivo: null,
          },
        },
      ).status,
    ).toBe("prazo_encerrado");
  });

  test.each([
    ["credenciamento", 12],
    ["inexigibilidade", 9],
    ["pré-qualificação", 11],
  ])("%s: contrato é o normal, segue", (_, modalidade) => {
    expect(
      avaliarElegibilidade(
        { ...OUTRO_PORTAL, modalidade_id: modalidade, ato_da_compra: CONTRATO },
        { agora: AGORA },
      ),
    ).toBeNull();
  });
});
