import { urlDeTeste } from "tests/ambiente.js";
import { semear } from "../../../semear-edital.js";
import database from "infra/database.js";
import documento from "infra/documento.js";
import ia from "infra/ia.js";
import edital from "models/edital.js";
import exigenciasHandler from "pages/api/v1/editais/[id]/exigencias.js";
import { criarPdf } from "tests/fixtures/pdf.js";
import { chamar } from "tests/rota.js";

// Coerência de ponta a ponta na fronteira HTTP (issue #32):
// - GET /api/v1/editais (busca pública)
// - GET /api/v1/empresas/[cnpj]/oportunidades (Oportunidades)
// - GET /api/v1/editais/[id] (detalhe do edital)
// - POST /api/v1/editais/[id]/exigencias (leitura de exigências com download e IA simulados)
//
// Todos os 4 endpoints precisam escolher exatamente o mesmo arquivo principal,
// desempatando por:
//   1) tipo de documento (Edital 2 > Aviso 1 > Termo de Referência 4 > outros),
//   2) prioridade do título (edital > termo de referência/tr/aviso > outros >
//      anexos secundários minuta/projeto/planilha/modelo/prancha/orçamento/memorial),
//   3) data de publicação mais recente (nulos por último),
//   4) maior sequencial_documento.

const PREFIXO = "teste-arquivo-principal-";
const MARCA = "zzmarcaarquivoprincipal";
const RAMO = "zzarquivoprincipalramo";
const CNPJ = "ZZARQPRINCIP18";

const PAGINAS = [
  "EDITAL DE PREGÃO ELETRÔNICO\n8. DA HABILITAÇÃO\n" +
    "8.1. Certidão Negativa de Débitos relativos aos Tributos Federais e à Dívida Ativa da União.\n" +
    "8.2. A empresa deverá apresentar toda a documentação de habilitação exigida no certame.",
];

const CERTIDAO = {
  categoria: "fiscal",
  documento: "certidao_federal",
  descricao: "Certidão negativa de débitos federais.",
  trecho:
    "Certidão Negativa de Débitos relativos aos Tributos Federais e à Dívida Ativa da União",
};

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

function arq(
  caso,
  sequencialDocumento,
  {
    titulo,
    tipoDocumentoId = 2,
    tipoDocumentoNome = "Edital",
    dataPublicacaoPncp = "2026-10-01T10:00:00",
  },
) {
  return {
    sequencialDocumento,
    titulo,
    tipoDocumentoId,
    tipoDocumentoNome,
    url: `https://pncp.gov.br/arquivos/${caso}/${sequencialDocumento}`,
    dataPublicacaoPncp,
  };
}

const CASOS = [
  {
    nome: "empate-tipo-edital-vs-planilha-e-minuta-mais-novas",
    arquivos: [
      arq("empate-tipo-edital-vs-planilha-e-minuta-mais-novas", 1, {
        titulo: "Edital PE 01-2026.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("empate-tipo-edital-vs-planilha-e-minuta-mais-novas", 2, {
        titulo: "Planilha de Preços.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("empate-tipo-edital-vs-planilha-e-minuta-mais-novas", 3, {
        titulo: "Minuta do Contrato.pdf",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
    ],
    esperado: {
      titulo: "Edital PE 01-2026.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/empate-tipo-edital-vs-planilha-e-minuta-mais-novas/1",
    },
    urlsBaixadasEsperadas: [
      "https://pncp.gov.br/arquivos/empate-tipo-edital-vs-planilha-e-minuta-mais-novas/1",
    ],
  },
  {
    nome: "empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta",
    arquivos: [
      arq("empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta", 1, {
        titulo: "Edital PE 02-2026.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta", 2, {
        titulo: "Termo de Referência.pdf",
        dataPublicacaoPncp: "2026-10-03T10:00:00",
      }),
      arq("empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta", 3, {
        titulo: "Minuta do Contrato.pdf",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
    ],
    esperado: {
      titulo: "Edital PE 02-2026.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta/1",
    },
    urlsBaixadasEsperadas: [
      "https://pncp.gov.br/arquivos/empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta/1",
      "https://pncp.gov.br/arquivos/empate-tipo-edital-e-tr-lidos-antes-de-pular-minuta/2",
    ],
  },
  {
    nome: "tipo-antes-do-titulo",
    arquivos: [
      arq("tipo-antes-do-titulo", 1, {
        titulo: "Planilha.pdf",
        tipoDocumentoId: 2,
        tipoDocumentoNome: "Edital",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("tipo-antes-do-titulo", 2, {
        titulo: "Edital-aviso.pdf",
        tipoDocumentoId: 1,
        tipoDocumentoNome: "Aviso de Contratação Direta",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("tipo-antes-do-titulo", 3, {
        titulo: "Edital-tr.pdf",
        tipoDocumentoId: 4,
        tipoDocumentoNome: "Termo de Referência",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
      arq("tipo-antes-do-titulo", 4, {
        titulo: "Edital-outro.pdf",
        tipoDocumentoId: 16,
        tipoDocumentoNome: "Outros Documentos",
        dataPublicacaoPncp: "2026-10-07T10:00:00",
      }),
    ],
    esperado: {
      titulo: "Planilha.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/tipo-antes-do-titulo/1",
    },
  },
  {
    nome: "tr-com-acento-antes-de-minuta-do-edital-e-orcamento",
    arquivos: [
      arq("tr-com-acento-antes-de-minuta-do-edital-e-orcamento", 1, {
        titulo: "Termo de Referência.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("tr-com-acento-antes-de-minuta-do-edital-e-orcamento", 2, {
        titulo: "anexo-geral.pdf",
        dataPublicacaoPncp: "2026-10-02T10:00:00",
      }),
      arq("tr-com-acento-antes-de-minuta-do-edital-e-orcamento", 3, {
        titulo: "Minuta do Edital.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("tr-com-acento-antes-de-minuta-do-edital-e-orcamento", 4, {
        titulo: "Orçamento Estimado.pdf",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
    ],
    esperado: {
      titulo: "Termo de Referência.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/tr-com-acento-antes-de-minuta-do-edital-e-orcamento/1",
    },
  },
  {
    nome: "tr-com-fronteira-de-palavra-antes-de-contrato",
    arquivos: [
      arq("tr-com-fronteira-de-palavra-antes-de-contrato", 1, {
        titulo: "ANEXO_TR_01.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("tr-com-fronteira-de-palavra-antes-de-contrato", 2, {
        titulo: "contrato.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("tr-com-fronteira-de-palavra-antes-de-contrato", 3, {
        titulo: "extrato.pdf",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
    ],
    esperado: {
      titulo: "ANEXO_TR_01.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/tr-com-fronteira-de-palavra-antes-de-contrato/1",
    },
  },
  {
    nome: "ignora-pasta-no-titulo",
    arquivos: [
      arq("ignora-pasta-no-titulo", 1, {
        titulo: "minutas/Edital PE 10-2026.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("ignora-pasta-no-titulo", 2, {
        titulo: "pasta/Minuta do Edital.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
    ],
    esperado: {
      titulo: "minutas/Edital PE 10-2026.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/ignora-pasta-no-titulo/1",
    },
    urlsBaixadasEsperadas: [
      "https://pncp.gov.br/arquivos/ignora-pasta-no-titulo/1",
    ],
  },
  {
    nome: "anexo-comum-antes-de-memorial-modelo-prancha-projeto",
    arquivos: [
      arq("anexo-comum-antes-de-memorial-modelo-prancha-projeto", 1, {
        titulo: "anexo-comum.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("anexo-comum-antes-de-memorial-modelo-prancha-projeto", 2, {
        titulo: "Memorial Descritivo.pdf",
        dataPublicacaoPncp: "2026-10-03T10:00:00",
      }),
      arq("anexo-comum-antes-de-memorial-modelo-prancha-projeto", 3, {
        titulo: "Modelo de Proposta.pdf",
        dataPublicacaoPncp: "2026-10-04T10:00:00",
      }),
      arq("anexo-comum-antes-de-memorial-modelo-prancha-projeto", 4, {
        titulo: "Prancha 01.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("anexo-comum-antes-de-memorial-modelo-prancha-projeto", 5, {
        titulo: "Projeto Básico.pdf",
        dataPublicacaoPncp: "2026-10-06T10:00:00",
      }),
    ],
    esperado: {
      titulo: "anexo-comum.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/anexo-comum-antes-de-memorial-modelo-prancha-projeto/1",
    },
  },
  {
    nome: "empate-tipo-e-titulo-desempata-por-data-com-nulo-por-ultimo",
    arquivos: [
      arq("empate-tipo-e-titulo-desempata-por-data-com-nulo-por-ultimo", 1, {
        titulo: "edital-antigo.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("empate-tipo-e-titulo-desempata-por-data-com-nulo-por-ultimo", 2, {
        titulo: "edital-retificado.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("empate-tipo-e-titulo-desempata-por-data-com-nulo-por-ultimo", 10, {
        titulo: "edital-sem-data.pdf",
        dataPublicacaoPncp: null,
      }),
    ],
    esperado: {
      titulo: "edital-retificado.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/empate-tipo-e-titulo-desempata-por-data-com-nulo-por-ultimo/2",
    },
  },
  {
    nome: "empate-tipo-titulo-e-data-desempata-por-sequencial",
    arquivos: [
      arq("empate-tipo-titulo-e-data-desempata-por-sequencial", 2, {
        titulo: "edital-v1.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("empate-tipo-titulo-e-data-desempata-por-sequencial", 7, {
        titulo: "edital-v2.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
      arq("empate-tipo-titulo-e-data-desempata-por-sequencial", 4, {
        titulo: "edital-v3.pdf",
        dataPublicacaoPncp: "2026-10-05T10:00:00",
      }),
    ],
    esperado: {
      titulo: "edital-v2.pdf",
      tipo_documento_nome: "Edital",
      url: "https://pncp.gov.br/arquivos/empate-tipo-titulo-e-data-desempata-por-sequencial/7",
    },
  },
  {
    nome: "outros-tipos-desempatam-pelo-titulo",
    arquivos: [
      arq("outros-tipos-desempatam-pelo-titulo", 1, {
        titulo: "Edital Completo.pdf",
        tipoDocumentoId: 99,
        tipoDocumentoNome: "Outros",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      }),
      arq("outros-tipos-desempatam-pelo-titulo", 2, {
        titulo: "Planilha de Itens.xlsx",
        tipoDocumentoId: 16,
        tipoDocumentoNome: "Outros Documentos",
        dataPublicacaoPncp: "2026-10-08T10:00:00",
      }),
    ],
    esperado: {
      titulo: "Edital Completo.pdf",
      tipo_documento_nome: "Outros",
      url: "https://pncp.gov.br/arquivos/outros-tipos-desempatam-pelo-titulo/1",
    },
  },
  {
    nome: "sem-anexos",
    arquivos: [],
    esperado: null,
  },
];

async function buscarJson(caminho) {
  const resposta = await fetch(`${urlDeTeste()}${caminho}`);

  expect(resposta.status).toBe(200);

  return resposta.json();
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

function nomeDe(numero) {
  return numero.replace(PREFIXO, "");
}

const ids = new Map();
let daBusca;
let dasOportunidades;
const doDetalhe = new Map();

beforeAll(async () => {
  await limpar();

  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome,
        codigo_ibge, ramos)
      VALUES ($1, 'EMPRESA ARQUIVO PRINCIPAL LTDA', 'SP', 'São Paulo',
        '3550308', $2);
    `,
    values: [CNPJ, [RAMO]],
  });

  for (const caso of CASOS) {
    const { id } = await semear(
      {
        numeroControlePNCP: PREFIXO + caso.nome,
        objetoCompra: `AQUISIÇÃO DE MATERIAIS ${MARCA}`,
        modalidadeId: 6,
        modalidadeNome: "Pregão - Eletrônico",
        situacaoCompraId: 1,
        dataAberturaProposta: daquiADias(-2),
        dataEncerramentoProposta: daquiADias(15),
        dataAtualizacaoGlobal: "2026-10-10T10:00:00",
        anoCompra: 2026,
        sequencialCompra: 1,
        orgaoEntidade: {
          cnpj: "46374500000194",
          razaoSocial: "ÓRGÃO DE TESTE",
        },
        unidadeOrgao: {
          ufSigla: "SP",
          municipioNome: "São Paulo",
          codigoIbge: "3550308",
        },
      },
      { ramos: [RAMO], arquivos: caso.arquivos },
    );

    ids.set(caso.nome, id);
  }

  const [busca, oportunidades] = await Promise.all([
    buscarJson(
      `/api/v1/editais?palavra=${encodeURIComponent(MARCA)}&por_pagina=50`,
    ),
    buscarJson(`/api/v1/empresas/${CNPJ}/oportunidades?por_pagina=50`),
  ]);

  daBusca = new Map(
    busca.editais.map((item) => [nomeDe(item.numero_controle_pncp), item]),
  );
  dasOportunidades = new Map(
    oportunidades.editais.map((item) => [
      nomeDe(item.numero_controle_pncp),
      item,
    ]),
  );

  for (const caso of CASOS) {
    doDetalhe.set(
      caso.nome,
      await buscarJson(`/api/v1/editais/${ids.get(caso.nome)}`),
    );
  }
}, 60000);

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(limpar);

describe.each(CASOS.map((caso) => [caso.nome, caso]))("%s", (nome, caso) => {
  test("busca pública, Oportunidades e detalhe do edital devolvem o mesmo arquivo_principal", () => {
    const naBusca = daBusca.get(nome);
    const naOportunidade = dasOportunidades.get(nome);
    const noDetalhe = doDetalhe.get(nome);

    expect(naBusca.arquivo_principal).toEqual(caso.esperado);
    expect(naOportunidade.arquivo_principal).toEqual(caso.esperado);
    expect(noDetalhe.arquivo_principal).toEqual(caso.esperado);
  });

  test("POST /api/v1/editais/[id]/exigencias aplica exatamente a mesma prioridade", async () => {
    const id = ids.get(nome);
    const download = jest
      .spyOn(documento, "baixar")
      .mockResolvedValue(criarPdf(PAGINAS));
    jest.spyOn(ia, "configurada").mockReturnValue(true);
    jest.spyOn(ia, "gerarJson").mockResolvedValue({
      dados: { traz_exigencias: true, exigencias: [CERTIDAO] },
      modelo: "modelo-de-teste",
    });

    const resposta = await chamar(exigenciasHandler, {
      metodo: "POST",
      query: { id },
    });

    expect(resposta.status).toBe(200);

    if (caso.esperado === null) {
      expect(resposta.corpo).toMatchObject({
        situacao: "sem_arquivo",
        arquivo: null,
      });
      expect(download).not.toHaveBeenCalled();

      return;
    }

    expect(download.mock.calls[0][0]).toBe(caso.esperado.url);
    expect(resposta.corpo).toMatchObject({
      situacao: "lidas",
      arquivo: {
        titulo: caso.esperado.titulo,
        url: caso.esperado.url,
      },
    });

    if (caso.urlsBaixadasEsperadas) {
      expect(download.mock.calls.map(([url]) => url)).toEqual(
        caso.urlsBaixadasEsperadas,
      );
    }
  });
});
