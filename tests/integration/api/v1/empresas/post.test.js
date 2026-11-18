import { execSync } from "node:child_process";
import database from "infra/database.js";
import empresas from "pages/api/v1/empresas/index.js";

// Respostas reais da BrasilAPI (ver docs/fonte-de-cnpj.md). Nenhum teste
// chama a fonte de verdade: o fetch é simulado.
import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";
import baixada from "tests/fixtures/brasilapi/baixada-67112284000189.json";

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

// Os CNPJs das respostas reais: a rota confere os dígitos verificadores.
const CNPJ_ATIVA = "26546841000192";
const CNPJ_BAIXADA = "67112284000189";

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = ANY($1);",
    values: [[CNPJ_ATIVA, CNPJ_BAIXADA]],
  });
}

// Simula a fonte de CNPJ. `resposta` é o JSON da empresa (200), um número
// (aquele status) ou um Error (a rede falhou).
function simularFonte(resposta, { retryAfter } = {}) {
  return jest.spyOn(global, "fetch").mockImplementation(async () => {
    if (resposta instanceof Error) throw resposta;

    if (typeof resposta === "number") {
      return {
        ok: false,
        status: resposta,
        headers: new Headers(retryAfter ? { "retry-after": retryAfter } : {}),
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

async function chamar(body, { metodo = "POST" } = {}) {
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
      // Passa pelo JSON, como na resposta de verdade (datas viram texto).
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
  };

  await empresas({ method: metodo, body, query: {} }, response);

  return resposta;
}

async function contar(cnpj) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM empresas WHERE cnpj = $1;",
    values: [cnpj],
  });

  return resultado.rows[0].total;
}

describe("cadastro", () => {
  test("CNPJ novo: consulta, converte, salva e responde 201", async () => {
    simularFonte(ativa);

    const resposta = await chamar({ cnpj: "26.546.841/0001-92" });

    expect(resposta.status).toBe(201);
    expect(resposta.corpo.empresa).toMatchObject({
      cnpj: CNPJ_ATIVA,
      razao_social: "REI ASSISTENCIA LTDA",
      nome_fantasia: "REI ASSISTENCIA",
      uf_sigla: "SP",
      municipio_nome: "SAO PAULO",
      situacao_cadastral_nome: "ATIVA",
      pode_licitar: true,
      ramos: [
        { id: "ti", nome: "Tecnologia da informação" },
        { id: "alimentacao", nome: "Alimentação" },
      ],
    });
    expect(resposta.corpo.aviso).toBeNull();
    expect(await contar(CNPJ_ATIVA)).toBe(1);
  });

  test("CNPJ já cadastrado: 200 com os dados atualizados, sem duplicar", async () => {
    simularFonte(ativa);
    const primeira = await chamar({ cnpj: CNPJ_ATIVA });

    jest.restoreAllMocks();
    simularFonte({ ...ativa, nome_fantasia: "REI NOVO NOME" });
    const segunda = await chamar({ cnpj: CNPJ_ATIVA });

    expect(segunda.status).toBe(200);
    expect(segunda.corpo.empresa.id).toBe(primeira.corpo.empresa.id);
    expect(segunda.corpo.empresa.nome_fantasia).toBe("REI NOVO NOME");
    expect(await contar(CNPJ_ATIVA)).toBe(1);
  });

  test("empresa que não está ativa é cadastrada, com o aviso de que não pode licitar", async () => {
    simularFonte(baixada);

    const resposta = await chamar({ cnpj: CNPJ_BAIXADA });

    expect(resposta.status).toBe(201);
    expect(resposta.corpo.empresa.pode_licitar).toBe(false);
    expect(resposta.corpo.aviso).toBe(
      "A empresa está BAIXADA na Receita Federal e não pode participar de licitações.",
    );
    expect(await contar(CNPJ_BAIXADA)).toBe(1);
  });

  test("LGPD: a resposta não traz os sócios", async () => {
    simularFonte(ativa);

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });
    const texto = JSON.stringify(resposta.corpo);

    for (const socio of ativa.qsa) {
      expect(texto).not.toContain(socio.nome_socio);
    }
  });
});

describe("erros", () => {
  test.each([
    [{ cnpj: "26546841000193" }],
    [{ cnpj: "11111111111111" }],
    [{ cnpj: "123" }],
    [{ cnpj: 26546841000192 }],
    [{}],
    [undefined],
  ])("CNPJ inválido (%p): 400, sem chamar a fonte", async (body) => {
    const fetchSimulado = simularFonte(ativa);

    const resposta = await chamar(body);

    expect(resposta.status).toBe(400);
    expect(resposta.corpo.erro).toEqual(expect.stringContaining("inválido"));
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  test("CNPJ que não existe na Receita: 404", async () => {
    simularFonte(404);

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(404);
    expect(resposta.corpo.erro).toBe(
      `CNPJ ${CNPJ_ATIVA} não encontrado na Receita Federal.`,
    );
    expect(await contar(CNPJ_ATIVA)).toBe(0);
  });

  test("fonte fora do ar: 502", async () => {
    simularFonte(503);

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(502);
    expect(resposta.corpo.erro).toBe(
      "A consulta de CNPJ está fora do ar. Tente de novo em alguns minutos.",
    );
  });

  test("rede fora: 502", async () => {
    simularFonte(new TypeError("fetch failed"));

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(502);
  });

  test("limite de consultas: 503 com Retry-After", async () => {
    simularFonte(429, { retryAfter: "30" });

    const resposta = await chamar({ cnpj: CNPJ_ATIVA });

    expect(resposta.status).toBe(503);
    expect(resposta.cabecalhos["retry-after"]).toBe("30");
    expect(resposta.corpo.erro).toBe(
      "Limite de consultas de CNPJ estourado. Tente de novo em 30 segundos.",
    );
  });

  test("outro método: 405", async () => {
    const resposta = await chamar({ cnpj: CNPJ_ATIVA }, { metodo: "GET" });

    expect(resposta.status).toBe(405);
    expect(resposta.cabecalhos.allow).toBe("POST");
  });
});
