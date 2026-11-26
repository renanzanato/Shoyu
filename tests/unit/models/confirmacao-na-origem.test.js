const confirmacao = require("../../../models/confirmacao-na-origem.js");

// Quanto vale o que a plataforma de origem confirmou e o estado que o resto
// do Shoyu usa. Resultado inconclusivo nunca vira confirmação.

const AGORA = new Date("2026-11-22T15:00:00Z");
const BLL = "https://bllcompras.com/Process/ProcessView?param1=[gkz]abc";

function horasAntes(horas) {
  return new Date(AGORA.getTime() - horas * 60 * 60 * 1000);
}

const EDITAL = {
  link_sistema_origem: BLL,
  data_atualizacao_global: new Date("2026-11-01T13:00:00Z"),
};

function conferencia(campos = {}) {
  const confirmadoEm = campos.confirmado_em ?? horasAntes(1);

  return {
    plataforma: "bll",
    url: BLL,
    estado: "nao_aceitando",
    fase: "encerrada",
    texto: "HOMOLOGADO",
    encerramento: null,
    motivo: null,
    confirmado_em: confirmadoEm,
    valido_ate: confirmacao.validoAte(
      {
        estado: campos.estado ?? "nao_aceitando",
        fase: campos.fase ?? "encerrada",
      },
      confirmadoEm,
    ),
    conferido_em: confirmadoEm,
    tentativa_resultado: "confirmado",
    ...campos,
  };
}

describe("validoAte: por estado", () => {
  test("aceitando: 3 horas", () => {
    expect(
      confirmacao.validoAte({ estado: "aceitando", fase: "aberta" }, AGORA),
    ).toEqual(new Date("2026-11-22T18:00:00Z"));
  });

  test("aceitando com o prazo da plataforma antes das 3 horas: vale as 3 horas, é o prazo que fecha", () => {
    // Se a validade acabasse no prazo, o edital cairia nas regras do PNCP,
    // cujo prazo pode ser mais tarde.
    expect(
      confirmacao.validoAte(
        {
          estado: "aceitando",
          fase: "aberta",
          encerramento: new Date("2026-11-22T16:00:00Z"),
        },
        AGORA,
      ),
    ).toEqual(new Date("2026-11-22T18:00:00Z"));
  });

  test("suspensa: 3 horas, porque pode reabrir", () => {
    expect(
      confirmacao.validoAte(
        { estado: "nao_aceitando", fase: "suspensa" },
        AGORA,
      ),
    ).toEqual(new Date("2026-11-22T18:00:00Z"));
  });

  test("encerrada (disputa, habilitação, homologado...): 7 dias", () => {
    expect(
      confirmacao.validoAte(
        { estado: "nao_aceitando", fase: "encerrada" },
        AGORA,
      ),
    ).toEqual(new Date("2026-11-29T15:00:00Z"));
  });

  test("não confirmado: não tem validade", () => {
    expect(
      confirmacao.validoAte(
        { estado: "nao_confirmado", fase: "desconhecida" },
        AGORA,
      ),
    ).toBeNull();
  });
});

describe("estadoNaOrigem", () => {
  test("confirmação que vale: o estado, com fonte, fase e horário", () => {
    expect(
      confirmacao.estadoNaOrigem(EDITAL, conferencia(), AGORA),
    ).toMatchObject({
      estado: "nao_aceitando",
      fase: "encerrada",
      texto: "HOMOLOGADO",
      fonte: { nome: "BLL Compras", link: BLL },
      confirmadoEm: horasAntes(1),
      validoAte: new Date("2026-11-29T14:00:00Z"),
      plataforma: "BLL Compras",
    });
  });

  test("encerrada confirmada há 2 dias, com as tentativas seguintes falhando: continua valendo", () => {
    const estado = confirmacao.estadoNaOrigem(
      EDITAL,
      conferencia({
        confirmado_em: horasAntes(48),
        conferido_em: horasAntes(0.5),
        tentativa_resultado: "timeout",
      }),
      AGORA,
    );

    expect(estado.estado).toBe("nao_aceitando");
  });

  test("aceitando confirmado há mais de 3 horas: venceu, não confirmado", () => {
    expect(
      confirmacao.estadoNaOrigem(
        EDITAL,
        conferencia({
          estado: "aceitando",
          fase: "aberta",
          texto: "RECEPÇÃO DE PROPOSTAS",
          confirmado_em: horasAntes(3.5),
          conferido_em: horasAntes(0.5),
          tentativa_resultado: "limite_de_consulta",
        }),
        AGORA,
      ),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "confirmacao_vencida",
      ultimaTentativa: "limite_de_consulta",
      fonte: null,
      confirmadoEm: null,
      explicacao: "a última confirmação na plataforma venceu",
    });
  });

  test("encerrada confirmada há mais de 7 dias: venceu", () => {
    expect(
      confirmacao.estadoNaOrigem(
        EDITAL,
        conferencia({ confirmado_em: horasAntes(7 * 24 + 1) }),
        AGORA,
      ).motivo,
    ).toBe("confirmacao_vencida");
  });

  test("o PNCP republicou o edital depois da confirmação: não confirmado até conferir de novo", () => {
    expect(
      confirmacao.estadoNaOrigem(
        { ...EDITAL, data_atualizacao_global: horasAntes(0.5) },
        conferencia(),
        AGORA,
      ),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "republicado_no_pncp",
    });
  });

  test("nunca confirmou: o motivo da última tentativa, e o texto desconhecido junto", () => {
    expect(
      confirmacao.estadoNaOrigem(
        EDITAL,
        conferencia({
          estado: "nao_confirmado",
          fase: "desconhecida",
          texto: "EM ANÁLISE DE AMOSTRAS",
          confirmado_em: null,
          valido_ate: null,
          tentativa_resultado: "fase_desconhecida",
        }),
        AGORA,
      ),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "fase_desconhecida",
      texto: "EM ANÁLISE DE AMOSTRAS",
      fonte: null,
    });
  });

  test.each([
    "timeout",
    "link_indisponivel",
    "bloqueado",
    "limite_de_consulta",
  ])(
    "tentativa com %s e nada confirmado antes: não confirmado, nunca aceitando",
    (motivo) => {
      expect(
        confirmacao.estadoNaOrigem(
          EDITAL,
          conferencia({
            estado: "nao_confirmado",
            fase: "desconhecida",
            texto: null,
            confirmado_em: null,
            valido_ate: null,
            tentativa_resultado: motivo,
          }),
          AGORA,
        ),
      ).toMatchObject({ estado: "nao_confirmado", motivo });
    },
  );

  test("plataforma lida, nunca conferida: não confirmado", () => {
    expect(confirmacao.estadoNaOrigem(EDITAL, null, AGORA)).toMatchObject({
      estado: "nao_confirmado",
      motivo: "nao_conferido",
      plataforma: "BLL Compras",
    });
  });

  test("Compras.gov.br: sem integração, com o nome da plataforma", () => {
    expect(
      confirmacao.estadoNaOrigem(
        {
          link_sistema_origem:
            "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras",
        },
        null,
        AGORA,
      ),
    ).toMatchObject({
      estado: "nao_confirmado",
      motivo: "sem_integracao",
      plataforma: "Compras.gov.br",
      explicacao: "o Shoyu ainda não lê a fase nesta plataforma",
    });
  });

  test.each([
    ["https://bll.org.br/Process/ProcessView?param1=x", "BLL Compras"],
    ["https://bnc.org.br/Process/ProcessView?param1=x", "BNC Compras"],
    ["https://licitanet.com.br/sessao/195943", "Licitanet"],
    [
      "https://licitacoes-e.bb.com.br/aop-inter-estatico/visualizar-processo-publico/1",
      "Licitações-e (BB)",
    ],
    [
      "https://licitacoes-e2.bb.com.br/aop-inter-estatico/visualizar-processo-publico/2",
      "Licitações-e (BB)",
    ],
  ])(
    "%s: sem integração, preservando o nome amigável (%s)",
    (link, nomeEsperado) => {
      expect(
        confirmacao.estadoNaOrigem({ link_sistema_origem: link }, null, AGORA),
      ).toMatchObject({
        estado: "nao_confirmado",
        motivo: "sem_integracao",
        plataforma: nomeEsperado,
        explicacao: "o Shoyu ainda não lê a fase nesta plataforma",
      });
    },
  );

  test("sem link no PNCP: não confirmado", () => {
    expect(
      confirmacao.estadoNaOrigem({ link_sistema_origem: null }, null, AGORA),
    ).toMatchObject({ estado: "nao_confirmado", motivo: "sem_link" });
  });
});
