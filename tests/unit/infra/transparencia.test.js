const transparencia = require("../../../infra/transparencia.js");

// Montado a partir da especificação OpenAPI do Portal (sem chave não deu
// para ver uma resposta real; ver docs/sancoes-ceis-cnep.md). O último
// registro é de outro CNPJ (outra filial), para conferir o filtro.
const CEIS = require("../../fixtures/transparencia/ceis.json");

const CNPJ = "26546841000192";
const CHAVE = "chave-de-teste";

beforeEach(() => {
  process.env.TRANSPARENCIA_API_KEY = CHAVE;
});

afterEach(() => {
  delete process.env.TRANSPARENCIA_API_KEY;
  jest.restoreAllMocks();
});

function respostaJson(status, corpo) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Simula a API: `porCadastro` diz o que cada cadastro devolve na página 1
// (as próximas vêm vazias). Um número vira aquele status; um Error faz a
// rede falhar.
function simularPortal(porCadastro) {
  return jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    const endereco = new URL(url);
    const cadastro = endereco.pathname.split("/").pop();
    const resposta = porCadastro[cadastro] ?? [];

    if (resposta instanceof Error) throw resposta;
    if (typeof resposta === "number") return respostaJson(resposta, {});

    return respostaJson(
      200,
      endereco.searchParams.get("pagina") === "1" ? resposta : [],
    );
  });
}

describe("configurada", () => {
  test("com a chave no ambiente", () => {
    expect(transparencia.configurada()).toBe(true);
  });

  test("sem a chave", () => {
    delete process.env.TRANSPARENCIA_API_KEY;

    expect(transparencia.configurada()).toBe(false);
  });
});

describe("consultarSancoes", () => {
  test("consulta CEIS e CNEP pelo CNPJ, com a chave no cabeçalho", async () => {
    const fetchSimulado = simularPortal({ ceis: [], cnep: [] });

    await transparencia.consultarSancoes(CNPJ);

    const enderecos = fetchSimulado.mock.calls.map(([url]) => new URL(url));

    expect(enderecos.map((url) => url.pathname)).toEqual(
      expect.arrayContaining(["/api-de-dados/ceis", "/api-de-dados/cnep"]),
    );
    for (const url of enderecos) {
      expect(url.origin).toBe("https://api.portaldatransparencia.gov.br");
      expect(url.searchParams.get("codigoSancionado")).toBe(CNPJ);
    }
    expect(fetchSimulado.mock.calls[0][1].headers).toMatchObject({
      "chave-api-dados": CHAVE,
    });
  });

  test("converte as sanções do CNPJ e deixa de fora as de outro CNPJ", async () => {
    simularPortal({ ceis: CEIS, cnep: [] });

    expect(await transparencia.consultarSancoes(CNPJ)).toEqual([
      {
        cadastro: "CEIS",
        tipo: "Impedimento de licitar e contratar",
        orgao: "Prefeitura Municipal de Campinas",
        inicio: "2026-03-10",
        fim: "2027-03-10",
        abrangencia: "Somente no órgão sancionador",
        link: "https://diario.exemplo.gov.br/2026/03/12",
      },
      {
        cadastro: "CEIS",
        tipo: "Suspensão temporária",
        orgao: "Governo do Estado de São Paulo",
        inicio: "2020-02-01",
        fim: "2022-02-01",
        abrangencia: null,
        link: null,
      },
    ]);
  });

  test("pessoa.cnpjFormatado vazio (como vem na API real): usa o do sancionado", async () => {
    simularPortal({
      ceis: [{ ...CEIS[0], pessoa: { ...CEIS[0].pessoa, cnpjFormatado: "" } }],
    });

    expect(await transparencia.consultarSancoes(CNPJ)).toHaveLength(1);
  });

  test("junta as do CNEP, marcadas como CNEP", async () => {
    simularPortal({ ceis: [], cnep: [CEIS[0]] });

    const sancoes = await transparencia.consultarSancoes(CNPJ);

    expect(sancoes.map((sancao) => sancao.cadastro)).toEqual(["CNEP"]);
  });

  test("lê as páginas seguintes até vir uma vazia", async () => {
    const fetchSimulado = jest
      .spyOn(global, "fetch")
      .mockImplementation(async (url) => {
        const endereco = new URL(url);
        const pagina = Number(endereco.searchParams.get("pagina"));

        return respostaJson(
          200,
          endereco.pathname.endsWith("ceis") && pagina <= 2 ? [CEIS[0]] : [],
        );
      });

    const sancoes = await transparencia.consultarSancoes(CNPJ);

    expect(sancoes).toHaveLength(2);
    expect(fetchSimulado).toHaveBeenCalledTimes(4);
  });

  test("data fora do formato vira null", async () => {
    simularPortal({
      ceis: [{ ...CEIS[0], dataInicioSancao: "", dataFimSancao: "sem data" }],
    });

    const [sancao] = await transparencia.consultarSancoes(CNPJ);

    expect([sancao.inicio, sancao.fim]).toEqual([null, null]);
  });

  test("sem a chave: ErroTransparenciaNaoConfigurada, sem chamar a API", async () => {
    delete process.env.TRANSPARENCIA_API_KEY;
    const fetchSimulado = simularPortal({});

    await expect(transparencia.consultarSancoes(CNPJ)).rejects.toBeInstanceOf(
      transparencia.ErroTransparenciaNaoConfigurada,
    );
    expect(fetchSimulado).not.toHaveBeenCalled();
  });

  test.each([[401], [500], [new TypeError("fetch failed")]])(
    "API com erro (%p): ErroTransparenciaIndisponivel",
    async (erro) => {
      simularPortal({ ceis: erro, cnep: [] });

      await expect(transparencia.consultarSancoes(CNPJ)).rejects.toBeInstanceOf(
        transparencia.ErroTransparenciaIndisponivel,
      );
    },
  );
});
