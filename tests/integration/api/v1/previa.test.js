import database from "infra/database.js";
import oportunidade from "models/oportunidade.js";
import { ipDaRequisicao } from "models/previa-da-home.js";
import previa from "pages/api/v1/previa.js";

// Resposta real da BrasilAPI (ver docs/fonte-de-cnpj.md). Nenhum teste chama
// a fonte de verdade: o fetch é simulado.
import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

const CNPJ_ATIVA = "26546841000192";
const SITE = "https://site.shoyu.teste";
const IP = "203.0.113.7";

// Precisa do banco no ar (npm run services:up).
beforeAll(limpar, 30000);

beforeEach(() => {
  process.env.ORIGENS_DO_SITE = `${SITE}, http://localhost:4321`;
  // As oportunidades vêm prontas: aqui se testa a rota, o limite e o
  // formato, não a busca (testada em oportunidades/get.test.js).
  jest.spyOn(oportunidade, "listar").mockResolvedValue({
    total: 7,
    editais: [edital("e1"), edital("e2"), edital("e3")],
    foraDasNovas: [],
    ufs: ["SP"],
    motivoDaListaVazia: null,
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  delete process.env.ORIGENS_DO_SITE;
  delete process.env.CONFIAR_NO_PROXY;
  await limpar();
});

async function limpar() {
  await database.query("DELETE FROM consultas_da_previa;");
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ_ATIVA],
  });
}

function edital(id) {
  return {
    id,
    objeto_compra: `aquisição de computadores ${id}.`,
    resumo: null,
    orgao_razao_social: "Prefeitura de Campinas",
    valor_total_estimado: 48000,
    data_encerramento_proposta: "2026-11-28T10:00:00-03:00",
    nota: 82,
    ramos: ["ti"],
    elegibilidade: {
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo: "O prazo do PNCP ainda não acabou.",
      fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
    },
  };
}

// Simula a fonte de CNPJ. `resposta` é o JSON da empresa (200), um número
// (aquele status) ou um Error (a rede falhou).
function simularFonte(resposta) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return {
        ok: false,
        status: resposta,
        headers: new Headers(),
        json: async () => ({}),
      };
    }

    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => resposta,
    };
  });
}

async function chamar(
  body,
  { metodo = "POST", ip = IP, origem = SITE, cabecalhos = {} } = {},
) {
  const resposta = { status: null, corpo: null, cabecalhos: {} };

  const response = {
    setHeader(nome, valor) {
      resposta.cabecalhos[nome.toLowerCase()] = valor;
      return response;
    },
    status(codigo) {
      resposta.status = codigo;
      return response;
    },
    json(corpo) {
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
    end() {
      return response;
    },
  };

  await previa(
    {
      method: metodo,
      body,
      query: {},
      headers: { ...(origem ? { origin: origem } : {}), ...cabecalhos },
      socket: { remoteAddress: ip },
    },
    response,
  );

  return resposta;
}

describe("a Prévia", () => {
  test("a empresa e só 3 Oportunidades, no formato da tela, com o total real", async () => {
    simularFonte(ativa);

    const resposta = await chamar({ cnpj: "26.546.841/0001-92" });

    expect(resposta.status).toBe(200);
    expect(oportunidade.listar).toHaveBeenCalledWith(
      expect.objectContaining({ cnpj: CNPJ_ATIVA }),
      expect.objectContaining({ pagina: 1, porPagina: 3 }),
    );
    expect(resposta.corpo).toMatchObject({
      estado: "encontrou",
      empresa: { cnpj: CNPJ_ATIVA, nome: "REI ASSISTENCIA" },
      aviso: null,
      total: 7,
    });
    expect(resposta.corpo.oportunidades).toHaveLength(3);
    expect(resposta.corpo.oportunidades[0]).toEqual({
      id: "e1",
      titulo: "Aquisição de computadores e1",
      orgao: "Prefeitura de Campinas",
      valor: "R$ 48 mil",
      prazo: "até 28/11",
      encaixe: { nota: 82, classe: "t-ok" },
      elegibilidade: {
        status: "aberto",
        texto: "Aberto para nova proposta",
        motivo: "O prazo do PNCP ainda não acabou.",
        fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
      },
    });
  });

  test("sem edital que combine: o motivo da lista vazia", async () => {
    simularFonte(ativa);
    oportunidade.listar.mockResolvedValue({
      total: 0,
      editais: [],
      foraDasNovas: [],
      ufs: ["SP"],
      motivoDaListaVazia: null,
    });

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(200);
    expect(resposta.corpo).toMatchObject({
      estado: "sem_editais",
      total: 0,
      oportunidades: [],
      mensagem:
        "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
    });
  });
});

describe("erros", () => {
  test("CNPJ incompleto: 400 sem consultar a fonte", async () => {
    const fonte = simularFonte(ativa);

    const resposta = await chamar({ cnpj: "26.546.841" });

    expect(resposta.status).toBe(400);
    expect(resposta.corpo).toEqual({
      erro: "CNPJ inválido. Confira os 14 caracteres.",
    });
    expect(fonte).not.toHaveBeenCalled();
  });

  test("CNPJ com dígito errado: 400 sem consultar a fonte", async () => {
    const fonte = simularFonte(ativa);

    const resposta = await chamar({ cnpj: "26546841000100" });

    expect(resposta.status).toBe(400);
    expect(fonte).not.toHaveBeenCalled();
  });

  test("CNPJ que a Receita não conhece: 404", async () => {
    simularFonte(404);

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(404);
    expect(resposta.corpo).toEqual({
      erro: "Não achamos esse CNPJ na Receita Federal.",
    });
  });

  test("consulta de CNPJ fora do ar: 502 com texto neutro", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    simularFonte(new Error("rede caiu"));

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(502);
    expect(resposta.corpo).toEqual({
      erro: "A consulta está com problema agora. Tente de novo em alguns minutos.",
    });
  });

  test("outro método: 405", async () => {
    const resposta = await chamar(undefined, { metodo: "GET" });

    expect(resposta.status).toBe(405);
    expect(resposta.cabecalhos.allow).toBe("POST, OPTIONS");
  });
});

describe("limite de 5 consultas por IP por dia", () => {
  test("a sexta do mesmo IP recebe 429, com Retry-After até a meia-noite de Brasília", async () => {
    simularFonte(ativa);

    for (let vez = 1; vez <= 5; vez++) {
      expect((await chamar({ cnpj: CNPJ_ATIVA })).status).toBe(200);
    }
    const sexta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(sexta.status).toBe(429);
    expect(sexta.corpo).toEqual({
      erro: "Você já fez as consultas grátis de hoje. Crie a conta grátis para ver todas as oportunidades da empresa.",
    });
    const segundos = Number(sexta.cabecalhos["retry-after"]);
    expect(segundos).toBeGreaterThan(0);
    expect(segundos).toBeLessThanOrEqual(24 * 3600);
  });

  test("outro IP tem as suas 5", async () => {
    simularFonte(ativa);

    for (let vez = 1; vez <= 5; vez++) await chamar({ cnpj: CNPJ_ATIVA });

    expect(
      (await chamar({ cnpj: CNPJ_ATIVA }, { ip: "203.0.113.8" })).status,
    ).toBe(200);
  });

  test("CNPJ inválido não gasta consulta", async () => {
    simularFonte(ativa);

    for (let vez = 1; vez <= 3; vez++) {
      await chamar({ cnpj: "123" });
      await chamar({ cnpj: "26546841000100" });
    }
    for (let vez = 1; vez <= 5; vez++) {
      expect((await chamar({ cnpj: CNPJ_ATIVA })).status).toBe(200);
    }
  });

  test("o IP não é guardado, só o hash", async () => {
    simularFonte(ativa);

    await chamar({ cnpj: CNPJ_ATIVA });
    const { rows } = await database.query(
      "SELECT ip_hash, quantidade FROM consultas_da_previa;",
    );

    expect(rows).toEqual([
      { ip_hash: expect.stringMatching(/^[0-9a-f]{64}$/), quantidade: 1 },
    ]);
  });
});

describe("IP de quem pediu", () => {
  const pedido = (encaminhado) => ({
    headers: { "x-forwarded-for": encaminhado },
    socket: { remoteAddress: "10.0.0.1" },
  });

  test("sem proxy, o X-Forwarded-For é ignorado: o navegador pode inventá-lo", () => {
    expect(ipDaRequisicao(pedido("1.1.1.1"))).toBe("10.0.0.1");
  });

  test("atrás do proxy, vale o último endereço, o que o proxy acrescentou", () => {
    process.env.CONFIAR_NO_PROXY = "1";

    expect(ipDaRequisicao(pedido("1.1.1.1, 203.0.113.9"))).toBe("203.0.113.9");
  });
});

describe("CORS para o site em Astro", () => {
  test("a origem do site recebe a permissão", async () => {
    simularFonte(ativa);

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.cabecalhos["access-control-allow-origin"]).toBe(SITE);
    expect(resposta.cabecalhos.vary).toBe("Origin");
  });

  test("a pré-consulta do navegador (OPTIONS): 204 com os métodos e cabeçalhos", async () => {
    const resposta = await chamar(undefined, {
      metodo: "OPTIONS",
      origem: "http://localhost:4321",
    });

    expect(resposta.status).toBe(204);
    expect(resposta.cabecalhos).toMatchObject({
      "access-control-allow-origin": "http://localhost:4321",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "Content-Type",
    });
  });

  test("outra origem não recebe permissão", async () => {
    simularFonte(ativa);

    const resposta = await chamar(
      { cnpj: CNPJ_ATIVA },
      { origem: "https://outro.site" },
    );

    expect(resposta.cabecalhos["access-control-allow-origin"]).toBeUndefined();
  });
});
