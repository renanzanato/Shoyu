import { urlDeTeste } from "tests/ambiente.js";
import { semear } from "../../../../../semear-edital.js";
import database from "infra/database.js";
import edital from "models/edital.js";
import detalhes from "pages/api/v1/editais/[id]/index.js";
import {
  injetarRelogioDoPncp,
  simularFetchDoPncp,
} from "tests/integration/pncp-simulado.js";

// Respostas reais do PNCP (ver docs/pncp-itens-e-arquivos.md).
import editalDaDispensa from "tests/fixtures/pncp/edital-46634044000174-2024-166.json";
import itensDaDispensa from "tests/fixtures/pncp/itens-46634044000174-2024-166.json";
import arquivosDaDispensa from "tests/fixtures/pncp/arquivos-46634044000174-2024-166.json";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(async () => {
  await limpar();
}, 30000);

afterEach(async () => {
  delete process.env.SHOYU_PNCP_SOB_DEMANDA;
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-api-edital-";
const NUMERO = PREFIXO + "dispensa";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Salva o edital real da dispensa (com outro número de controle, para não
// se misturar com o de verdade) e devolve o id dele.
async function salvarEdital(campos = {}, opcoes = {}) {
  const { id } = await semear(
    {
      ...editalDaDispensa,
      numeroControlePNCP: NUMERO,
      ...campos,
    },
    opcoes,
  );

  return id;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function chamar(id, { metodo = "GET" } = {}) {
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
      // Passa pelo JSON, como na resposta de verdade (datas viram texto).
      resposta.corpo = JSON.parse(JSON.stringify(corpo));
      return response;
    },
  };

  await detalhes({ method: metodo, query: { id } }, response);

  return resposta;
}

test("devolve o edital com itens, arquivos, ramos e link do original", async () => {
  const id = await salvarEdital(
    {},
    { itens: itensDaDispensa, arquivos: arquivosDaDispensa },
  );

  const resposta = await chamar(id);

  expect(resposta.status).toBe(200);
  expect(resposta.corpo).toMatchObject({
    id,
    numero_controle_pncp: NUMERO,
    objeto_compra:
      "SERVICO DE LOCACAO DE BANHEIROS QUIMICOS PARA REALIZACAO DE EVENTOS-SECULT",
    modalidade_id: 8,
    modalidade_nome: "Dispensa",
    orgao_cnpj: "46634044000174",
    ano_compra: 2024,
    sequencial_compra: 166,
    unidade_uf_sigla: "SP",
    valor_total_estimado: 11960,
    ramos: [{ id: "servicos_gerais", nome: "Serviços gerais" }],
    link_pncp: "https://pncp.gov.br/app/editais/46634044000174/2024/166",
  });

  expect(resposta.corpo.itens).toHaveLength(2);
  expect(resposta.corpo.itens[0]).toEqual({
    id: expect.any(String),
    numero_item: itensDaDispensa[0].numeroItem,
    descricao: itensDaDispensa[0].descricao,
    quantidade: itensDaDispensa[0].quantidade,
    valor_unitario_estimado: itensDaDispensa[0].valorUnitarioEstimado,
    valor_total: itensDaDispensa[0].valorTotal,
    unidade_medida: itensDaDispensa[0].unidadeMedida,
    material_ou_servico: "S",
    orcamento_sigiloso: false,
    tipo_beneficio: itensDaDispensa[0].tipoBeneficio,
    tipo_beneficio_nome: itensDaDispensa[0].tipoBeneficioNome,
    catalogo_codigo_item: null,
    ncm_nbs_codigo: null,
    // Fora de qualquer Funil, o Shoyu não busca o resultado no PNCP.
    resultados: [],
  });
  // Na ordem do número do item.
  expect(resposta.corpo.itens.map((umItem) => umItem.numero_item)).toEqual(
    itensDaDispensa.map((umItem) => umItem.numeroItem).sort((a, b) => a - b),
  );

  expect(resposta.corpo.arquivos).toHaveLength(4);
  expect(resposta.corpo.arquivos[1]).toEqual({
    id: expect.any(String),
    sequencial_documento: 2,
    titulo: "12.tr.pdf",
    tipo_documento_id: 4,
    tipo_documento_nome: "Termo de Referência",
    url: "https://pncp.gov.br/pncp-api/v1/orgaos/46634044000174/compras/2024/166/arquivos/2",
    data_publicacao_pncp: "2024-08-19T18:49:11.000Z",
  });
  expect(resposta.corpo.arquivo_principal).toEqual({
    titulo: "aviso.compras.cpl.312-atualizado.pdf",
    tipo_documento_nome: "Aviso de Contratação Direta",
    url: "https://pncp.gov.br/pncp-api/v1/orgaos/46634044000174/compras/2024/166/arquivos/3",
  });
});

test("devolve a elegibilidade calculada pelo model", async () => {
  const id = await salvarEdital({
    dataEncerramentoProposta: daquiADias(-1),
  });

  const { corpo } = await chamar(id);

  expect(corpo.elegibilidade).toMatchObject({
    status: "prazo_encerrado",
    texto: "Prazo de nova proposta encerrado",
    motivo: expect.stringMatching(/recebimento de propostas terminou/),
    fonte: { nome: "PNCP", link: expect.stringContaining("pncp.gov.br") },
  });
  expect(corpo.garantia).toMatchObject({ valida: false, horas: 3 });
});

test("devolve a Garantia coerente e hidrata o detalhe em consulta coesa única", async () => {
  const id = await salvarEdital(
    {
      dataAberturaProposta: daquiADias(-1),
      dataEncerramentoProposta: daquiADias(10),
    },
    {
      itens: itensDaDispensa.map((umItem) => ({
        ...umItem,
        temResultado: false,
        situacaoCompraItem: 1,
      })),
      arquivos: arquivosDaDispensa,
    },
  );

  const consultas = jest.spyOn(database, "query");

  try {
    const aberto = await chamar(id);

    expect(consultas).toHaveBeenCalledTimes(1);
    expect(aberto.corpo.garantia).toMatchObject({
      valida: true,
      horas: 3,
      conferido_em: expect.any(String),
    });
  } finally {
    consultas.mockRestore();
  }

  await database.query({
    text: "UPDATE conferencias SET conferido_em = now() - interval '4 hours' WHERE edital_id = $1;",
    values: [id],
  });

  const vencido = await chamar(id);

  expect(vencido.corpo.garantia).toMatchObject({ valida: false, horas: 3 });
});

test("não devolve o JSON bruto do PNCP nem as colunas internas", async () => {
  const id = await salvarEdital({}, { itens: itensDaDispensa });

  const { corpo } = await chamar(id);

  expect(corpo).not.toHaveProperty("dados_pncp");
  expect(corpo).not.toHaveProperty("busca");
  expect(corpo.itens[0]).not.toHaveProperty("dados_pncp");
  expect(corpo.itens[0]).not.toHaveProperty("edital_id");
});

describe("link do original", () => {
  test("é o link do sistema de origem, quando o PNCP informa", async () => {
    const id = await salvarEdital({
      linkSistemaOrigem: "https://compras.exemplo.gov.br/edital/166",
    });

    expect((await chamar(id)).corpo).toMatchObject({
      link_original: "https://compras.exemplo.gov.br/edital/166",
      link_pncp: "https://pncp.gov.br/app/editais/46634044000174/2024/166",
    });
  });

  test("link do sistema de origem que não é endereço: é a página do edital no PNCP", async () => {
    const id = await salvarEdital({ linkSistemaOrigem: "CONFORME EDITAL" });

    expect((await chamar(id)).corpo.link_original).toBe(
      "https://pncp.gov.br/app/editais/46634044000174/2024/166",
    );
  });

  test("link do sistema de origem sem https://: completa", async () => {
    const id = await salvarEdital({
      linkSistemaOrigem: "app2.ammlicita.org.br/pesquisa/21284",
    });

    expect((await chamar(id)).corpo.link_original).toBe(
      "https://app2.ammlicita.org.br/pesquisa/21284",
    );
  });

  test("sem link do sistema de origem, é a página do edital no PNCP", async () => {
    const id = await salvarEdital({ linkSistemaOrigem: null });

    expect((await chamar(id)).corpo.link_original).toBe(
      "https://pncp.gov.br/app/editais/46634044000174/2024/166",
    );
  });
});

test("edital sem itens, sem arquivos e ainda não classificado vem com listas vazias", async () => {
  const id = await salvarEdital({}, { ramos: null });

  expect((await chamar(id)).corpo).toMatchObject({
    itens: [],
    arquivos: [],
    arquivo_principal: null,
    ramos: [],
  });
});

test("edital encerrado continua acessível pelo id", async () => {
  const id = await salvarEdital({
    dataEncerramentoProposta: "2020-01-01T10:00:00",
  });

  expect((await chamar(id)).status).toBe(200);
});

describe("edital inexistente", () => {
  test("id que não existe: 404", async () => {
    const resposta = await chamar("00000000-0000-4000-8000-000000000000");

    expect(resposta.status).toBe(404);
    expect(resposta.corpo).toEqual({ erro: "Edital não encontrado." });
  });

  test("id que nem é um id: 404", async () => {
    for (const id of ["abc", "123", "'; DROP TABLE editais; --"]) {
      expect((await chamar(id)).status).toBe(404);
    }
  });

  test("pelo servidor de verdade: 404", async () => {
    const resposta = await fetch(
      `${urlDeTeste()}/api/v1/editais/00000000-0000-4000-8000-000000000000`,
    );

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({ erro: "Edital não encontrado." });
  });
});

test("pelo servidor de verdade, devolve o edital", async () => {
  const id = await salvarEdital();

  const resposta = await fetch(`${urlDeTeste()}/api/v1/editais/${id}`);

  expect(resposta.status).toBe(200);
  expect(await resposta.json()).toMatchObject({ id, itens: [], arquivos: [] });
});

test("método que não é GET: 405", async () => {
  const id = await salvarEdital();

  expect((await chamar(id, { metodo: "DELETE" })).status).toBe(405);
});

test("devolve como participar, com os itens exclusivos para ME/EPP", async () => {
  const id = await salvarEdital(
    {
      linkSistemaOrigem: "https://bllcompras.com/Process/ProcessView?param1=x",
    },
    {
      itens: itensDaDispensa.map((umItem) => ({ ...umItem, tipoBeneficio: 1 })),
    },
  );

  expect((await chamar(id)).corpo.como_participar).toEqual({
    plataforma: {
      nome: "BLL Compras",
      link: "https://bllcompras.com/Process/ProcessView?param1=x",
      como: expect.any(String),
    },
    modalidade: { nome: "Dispensa", explicacao: expect.any(String) },
    aviso: null,
    disputa: {
      nome: "Dispensa Com Disputa",
      explicacao: expect.any(String),
    },
    me_epp: [
      "Todos os itens são exclusivos para ME e EPP (o MEI conta como ME).",
    ],
    registro_de_precos: null,
    presencial: "CONFORME JUSTIFICATIVA INTERNA!",
  });
});

describe("hidratação sob demanda ao abrir o detalhe", () => {
  test("edital ainda sem itens nem arquivos: hidrata do PNCP antes de responder e não repete no acesso seguinte", async () => {
    const id = await salvarEdital({
      objetoCompra: "Aquisição de bens comuns",
      dataEncerramentoProposta: daquiADias(10),
    });

    process.env.SHOYU_PNCP_SOB_DEMANDA = "1";
    injetarRelogioDoPncp();
    const simulado = simularFetchDoPncp({
      itens: itensDaDispensa,
      arquivos: arquivosDaDispensa,
    });

    const primeira = await chamar(id);

    expect(primeira.status).toBe(200);
    expect(simulado.porRota.itens).toHaveLength(1);
    expect(simulado.porRota.arquivos).toHaveLength(1);
    expect(primeira.corpo.itens).toHaveLength(2);
    expect(primeira.corpo.arquivos).toHaveLength(4);
    expect(primeira.corpo.arquivo_principal).toEqual({
      titulo: "aviso.compras.cpl.312-atualizado.pdf",
      tipo_documento_nome: "Aviso de Contratação Direta",
      url: "https://pncp.gov.br/pncp-api/v1/orgaos/46634044000174/compras/2024/166/arquivos/3",
    });
    expect(primeira.corpo.detalhes_coletados_em).toEqual(expect.any(String));
    expect(primeira.corpo.arquivos_coletados_em).toEqual(expect.any(String));

    // Já hidratado: segundo acesso não chama mais o PNCP.
    const segunda = await chamar(id);

    expect(segunda.status).toBe(200);
    expect(simulado.porRota.itens).toHaveLength(1);
    expect(simulado.porRota.arquivos).toHaveLength(1);
    expect(segunda.corpo.itens).toHaveLength(2);
    expect(segunda.corpo.arquivos).toHaveLength(4);
  });

  test("edital com itens da Onda 2 e arquivos adiados: busca apenas arquivos sob demanda", async () => {
    const id = await salvarEdital(
      { dataEncerramentoProposta: daquiADias(10) },
      { itens: itensDaDispensa, arquivosColetados: false },
    );

    process.env.SHOYU_PNCP_SOB_DEMANDA = "1";
    injetarRelogioDoPncp();
    const simulado = simularFetchDoPncp({
      itens: () => {
        throw new Error("não deveria buscar itens novamente");
      },
      arquivos: arquivosDaDispensa,
    });

    const resposta = await chamar(id);

    expect(resposta.status).toBe(200);
    expect(simulado.porRota.itens).toHaveLength(0);
    expect(simulado.porRota.arquivos).toHaveLength(1);
    expect(resposta.corpo.itens).toHaveLength(2);
    expect(resposta.corpo.arquivos).toHaveLength(4);
    expect(resposta.corpo.arquivo_principal).toMatchObject({
      titulo: "aviso.compras.cpl.312-atualizado.pdf",
    });
    expect(resposta.corpo.arquivos_coletados_em).toEqual(expect.any(String));

    // Acesso seguinte já encontra arquivos_coletados_em preenchido.
    await chamar(id);
    expect(simulado.porRota.arquivos).toHaveLength(1);
  });

  test("degrada com segurança (sem 500 e sem gravação parcial) quando o PNCP falha", async () => {
    const idPendente = await salvarEdital({
      dataEncerramentoProposta: daquiADias(10),
    });

    process.env.SHOYU_PNCP_SOB_DEMANDA = "1";
    injetarRelogioDoPncp();
    simularFetchDoPncp({
      itens: itensDaDispensa,
      arquivos: () => ({ status: 500 }),
    });

    const falhaParcial = await chamar(idPendente);

    expect(falhaParcial.status).toBe(200);
    expect(falhaParcial.corpo).toMatchObject({
      id: idPendente,
      itens: [],
      arquivos: [],
      detalhes_coletados_em: null,
      arquivos_coletados_em: null,
    });

    // Também degrada com segurança quando apenas os arquivos adiados falham.
    const idAdiado = await salvarEdital(
      {
        numeroControlePNCP: PREFIXO + "adiado-falha",
        dataEncerramentoProposta: daquiADias(10),
      },
      { itens: itensDaDispensa, arquivosColetados: false },
    );

    jest.restoreAllMocks();
    injetarRelogioDoPncp();
    simularFetchDoPncp({
      arquivos: () => {
        throw new Error("falha de rede no PNCP");
      },
    });

    const falhaArquivos = await chamar(idAdiado);

    expect(falhaArquivos.status).toBe(200);
    expect(falhaArquivos.corpo.itens).toHaveLength(2);
    expect(falhaArquivos.corpo.arquivos).toEqual([]);
    expect(falhaArquivos.corpo.arquivos_coletados_em).toBeNull();
  });

  test("em modo offline de testes não consulta o PNCP e devolve os dados existentes", async () => {
    const id = await salvarEdital({
      dataEncerramentoProposta: daquiADias(10),
    });

    // SHOYU_MODO_DE_TESTE=1 e SHOYU_PNCP_SOB_DEMANDA ausente -> offline por padrão.
    const simulado = simularFetchDoPncp({
      itens: itensDaDispensa,
      arquivos: arquivosDaDispensa,
    });

    const resposta = await chamar(id);

    expect(resposta.status).toBe(200);
    expect(simulado.chamadas).toHaveLength(0);
    expect(resposta.corpo).toMatchObject({
      id,
      itens: [],
      arquivos: [],
      detalhes_coletados_em: null,
      arquivos_coletados_em: null,
    });
  });
});
