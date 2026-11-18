import { execSync } from "node:child_process";
import database from "infra/database.js";
import ia from "infra/ia.js";
import edital from "models/edital.js";
import empresas from "pages/api/v1/empresas/index.js";
import oportunidades from "pages/api/v1/empresas/[cnpj]/oportunidades.js";
import { getServerSideProps } from "pages/editais/[id].js";

// Resposta real da BrasilAPI, com o CNPJ trocado por um de teste.
import ativa from "tests/fixtures/brasilapi/ativa-26546841000192.json";

// Precisa do banco no ar (npm run services:up).
//
// Recarregar a página repete o que ela faz ao buscar: cadastra a empresa
// (POST /api/v1/empresas), lista as oportunidades e abre o edital. Nada
// disso pode chamar a IA: o resumo é feito na coleta e só lido daqui.
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEdital();
}, 30000);

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  restaurarAmbiente();
  await limpar();
});

const PREFIXO = "teste-recarregar-";
const NUMERO = PREFIXO + "luvas";
// CNPJ alfanumérico válido que não é de empresa nenhuma.
const CNPJ = "ZZTESTERECA029";
// Palavra que só este edital tem: a lista fica só com ele.
const PALAVRA = "zzrecarregar";

const RESUMO = {
  o_que_compra: "Notebooks para as escolas municipais.",
  quantidade_principal: null,
  valor: null,
  prazo: null,
  onde: "São Paulo/SP",
};

// A IA fica configurada, como em produção: se algum caminho da página
// tentasse resumir, ele chamaria a IA, e o teste veria.
const AMBIENTE_ORIGINAL = {
  IA_PROVEDOR: process.env.IA_PROVEDOR,
  IA_MODELO: process.env.IA_MODELO,
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
};

process.env.IA_PROVEDOR = "anthropic";
process.env.IA_MODELO = "claude-haiku-5-5";
process.env.ANTHROPIC_API_KEY = "chave-de-teste";

function restaurarAmbiente() {
  for (const [nome, valor] of Object.entries(AMBIENTE_ORIGINAL)) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
}

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

async function criarEdital() {
  await edital.salvar({
    numeroControlePNCP: NUMERO,
    objetoCompra: `Aquisição de notebooks ${PALAVRA}`,
    dataEncerramentoProposta: daquiADias(10),
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    anoCompra: 2026,
    sequencialCompra: 1,
    linkSistemaOrigem: "https://compras.exemplo.gov.br/luvas",
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: {
      ufSigla: "SP",
      municipioNome: "São Paulo",
      codigoIbge: "3550308",
    },
  });

  // A empresa da resposta real é de TI; o edital já tem o resumo da coleta.
  await database.query({
    text: `
      UPDATE editais SET ramos = $2, resumo = $3
      WHERE numero_controle_pncp = $1;
    `,
    values: [NUMERO, ["ti"], JSON.stringify(RESUMO)],
  });
}

async function limpar() {
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

// Simula a internet: a fonte de CNPJ responde; qualquer outro endereço
// (a IA, por exemplo) falha e fica registrado.
function simularInternet() {
  return jest.spyOn(global, "fetch").mockImplementation(async (url) => {
    if (String(url).includes(CNPJ)) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ ...ativa, cnpj: CNPJ }),
      };
    }

    throw new Error(`Chamada inesperada para ${url}`);
  });
}

async function chamar(rota, request) {
  const resposta = { status: null, corpo: null };

  const response = {
    setHeader() {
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
  };

  await rota(request, response);

  return resposta;
}

// O que a página faz quando a pessoa busca o CNPJ e abre o edital.
async function abrirAPagina() {
  const cadastro = await chamar(empresas, {
    method: "POST",
    body: { cnpj: CNPJ },
    query: {},
  });

  expect([200, 201]).toContain(cadastro.status);

  const lista = await chamar(oportunidades, {
    method: "GET",
    query: { cnpj: CNPJ, palavra: PALAVRA },
  });

  expect(lista.status).toBe(200);

  const [encontrado] = lista.corpo.editais;
  const pagina = await getServerSideProps({ params: { id: encontrado.id } });

  return { editais: lista.corpo.editais, pagina };
}

test("recarregar a página não chama a IA e mostra o mesmo resumo", async () => {
  expect(ia.configurada()).toBe(true);

  const internet = simularInternet();
  const gerarJson = jest.spyOn(ia, "gerarJson");

  const primeira = await abrirAPagina();
  const recarregada = await abrirAPagina();

  expect(gerarJson).not.toHaveBeenCalled();

  // A internet só foi usada para a fonte de CNPJ, uma vez por carga.
  const enderecos = internet.mock.calls.map(([url]) => String(url));

  expect(enderecos).toHaveLength(2);
  expect(enderecos.every((url) => url.includes(CNPJ))).toBe(true);

  // O resumo vem do banco, igual nas duas cargas.
  expect(primeira.editais).toHaveLength(1);
  expect(primeira.editais[0].resumo).toEqual(RESUMO);
  expect(recarregada.editais[0].resumo).toEqual(RESUMO);
  expect(recarregada.editais[0].nota).toBe(primeira.editais[0].nota);
  expect(recarregada.pagina.props.edital.resumo).toEqual(RESUMO);
});
