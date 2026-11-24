import { consultarPrevia } from "models/previa-da-home.js";

// Simula o fetch do navegador: cada rota responde [status, corpo]. Uma rota
// com Error faz a rede falhar.
function simularApi({ empresas, oportunidades }) {
  const chamadas = [];

  async function fetch(url, opcoes = {}) {
    chamadas.push({ url, metodo: opcoes.method ?? "GET" });

    const resposta = url.startsWith("/api/v1/empresas/")
      ? oportunidades
      : empresas;

    if (resposta instanceof Error) throw resposta;

    const [status, corpo] = resposta;

    return { ok: status < 400, status, json: async () => corpo };
  }

  return { fetch, chamadas };
}

const EMPRESA = {
  cnpj: "12ABC34501DE35",
  razao_social: "PAPELARIA EXEMPLO LTDA",
  nome_fantasia: null,
  cnae_principal_codigo: "4761003",
  cnae_principal_descricao: "Comércio varejista de artigos de papelaria",
  situacao_cadastral_nome: "ATIVA",
  municipio_nome: "CAMPINAS",
  uf_sigla: "SP",
  ramos: [{ id: "papelaria", nome: "Papelaria" }],
};

function edital(id, extra = {}) {
  return {
    id,
    objeto_compra: `aquisição de papel ${id}.`,
    resumo: null,
    orgao_razao_social: "Prefeitura de Campinas",
    valor_total_estimado: 48000,
    data_encerramento_proposta: "2026-11-28T10:00:00-03:00",
    nota: 82,
    elegibilidade: {
      status: "aberto",
      texto: "Aberto para nova proposta",
      motivo: "O prazo do PNCP ainda não acabou.",
      fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
    },
    ...extra,
  };
}

const OPORTUNIDADES = {
  total: 7,
  pagina: 1,
  por_pagina: 3,
  total_paginas: 3,
  motivo_da_lista_vazia: null,
  editais: [
    edital("e1", {
      resumo: { o_que_compra: "Papel A4 para as escolas." },
    }),
    // Fora do escopo da Elegibilidade (models/elegibilidade.js): null.
    edital("e2", {
      valor_total_estimado: null,
      data_encerramento_proposta: null,
      nota: 55,
      elegibilidade: null,
      link_pncp: "https://pncp.gov.br/app/editais/1/2026/2",
    }),
    edital("e3", { nota: 30 }),
  ],
  fora_das_novas: [edital("e9")],
};

test("pede só 3 Oportunidades às rotas de verdade e mostra o total real", async () => {
  const api = simularApi({
    empresas: [201, { empresa: EMPRESA, aviso: null }],
    oportunidades: [200, OPORTUNIDADES],
  });

  const previa = await consultarPrevia("12.ABC.345/01DE-35", {
    fetch: api.fetch,
  });

  expect(api.chamadas).toEqual([
    { url: "/api/v1/empresas", metodo: "POST" },
    {
      url: "/api/v1/empresas/12ABC34501DE35/oportunidades?por_pagina=3&pagina=1",
      metodo: "GET",
    },
  ]);
  expect(previa).toEqual({
    estado: "encontrou",
    empresa: {
      cnpj: "12ABC34501DE35",
      nome: "PAPELARIA EXEMPLO LTDA",
      atividade:
        "CNAE 4761-0/03 · comércio varejista de artigos de papelaria · Ativa · CAMPINAS/SP",
    },
    aviso: null,
    total: 7,
    oportunidades: [
      {
        id: "e1",
        titulo: "Papel A4 para as escolas",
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
      },
      {
        id: "e2",
        titulo: "Aquisição de papel e2",
        orgao: "Prefeitura de Campinas",
        valor: "valor não informado",
        prazo: "sem prazo",
        encaixe: { nota: 55, classe: "t-y" },
        elegibilidade: {
          status: "nao_avaliado",
          texto: "Prazo aberto no PNCP",
          motivo:
            "O Shoyu ainda não confere a fase deste tipo de edital na origem: vale o que o PNCP publica.",
          fonte: {
            nome: "PNCP",
            link: "https://pncp.gov.br/app/editais/1/2026/2",
          },
        },
      },
      {
        id: "e3",
        titulo: "Aquisição de papel e3",
        orgao: "Prefeitura de Campinas",
        valor: "R$ 48 mil",
        prazo: "até 28/11",
        encaixe: { nota: 30, classe: "t-n" },
        elegibilidade: {
          status: "aberto",
          texto: "Aberto para nova proposta",
          motivo: "O prazo do PNCP ainda não acabou.",
          fonte: { nome: "PNCP", link: "https://pncp.gov.br/x" },
        },
      },
    ],
  });
});

test("empresa sem Oportunidade aberta: o motivo, sem prévia", async () => {
  const api = simularApi({
    empresas: [
      200,
      { empresa: EMPRESA, aviso: "A empresa está BAIXADA na Receita." },
    ],
    oportunidades: [
      200,
      {
        ...OPORTUNIDADES,
        total: 0,
        total_paginas: 0,
        editais: [],
        motivo_da_lista_vazia: "Nenhum ramo identificado pelo CNAE.",
      },
    ],
  });

  const previa = await consultarPrevia(EMPRESA.cnpj, api);

  expect(previa).toMatchObject({
    estado: "sem_editais",
    empresa: { nome: "PAPELARIA EXEMPLO LTDA" },
    aviso: "A empresa está BAIXADA na Receita.",
    total: 0,
    oportunidades: [],
    mensagem: "Nenhum ramo identificado pelo CNAE.",
  });
});

describe("mensagens claras quando não dá para mostrar a empresa", () => {
  test("CNPJ incompleto não chega à API", async () => {
    const api = simularApi({ empresas: new Error("não devia chamar") });

    expect(await consultarPrevia("12.345", api)).toEqual({
      estado: "cnpj_invalido",
      mensagem: "CNPJ inválido. Confira os 14 caracteres.",
    });
    expect(api.chamadas).toEqual([]);
  });

  test("dígito verificador errado: a explicação da API", async () => {
    const api = simularApi({
      empresas: [400, { erro: "CNPJ inválido: confira os dígitos." }],
    });

    expect(await consultarPrevia("12ABC34501DE36", api)).toEqual({
      estado: "cnpj_invalido",
      mensagem: "CNPJ inválido: confira os dígitos.",
    });
  });

  test("não existe na Receita", async () => {
    const api = simularApi({ empresas: [404, { erro: "não achou" }] });

    expect(await consultarPrevia(EMPRESA.cnpj, api)).toEqual({
      estado: "nao_encontrada",
      mensagem: "Não achamos esse CNPJ na Receita Federal.",
    });
  });

  test.each([
    ["a Receita fora do ar", { empresas: [503, { erro: "fora" }] }],
    ["a rede caiu", { empresas: new Error("rede") }],
    [
      "as Oportunidades falharam",
      {
        empresas: [201, { empresa: EMPRESA, aviso: null }],
        oportunidades: [500, {}],
      },
    ],
  ])("indisponível (%s)", async (_, rotas) => {
    expect(await consultarPrevia(EMPRESA.cnpj, simularApi(rotas))).toEqual({
      estado: "erro",
      mensagem:
        "A consulta está com problema agora. Tente de novo em alguns minutos.",
    });
  });
});
