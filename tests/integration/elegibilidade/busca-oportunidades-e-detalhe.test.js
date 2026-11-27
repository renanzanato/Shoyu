import { urlDeTeste } from "infra/ambiente-de-teste.js";
import database from "infra/database.js";
import arquivo from "models/arquivo.js";
import edital from "models/edital.js";
import item from "models/item.js";

// Consistência na fronteira HTTP (issue #31):
// - GET /api/v1/editais (busca pública)
// - GET /api/v1/empresas/[cnpj]/oportunidades (Oportunidades)
// - GET /api/v1/editais/[id] (detalhe do edital)
// - GET /api/v1/status (exclusões por motivo e Confirmação na origem)
//
// Todos os 4 endpoints precisam aplicar exatamente as mesmas regras de
// Elegibilidade, Garantia (3 horas) e validade da Confirmação na origem.

const PREFIXO = "teste-tres-portas-";
const MARCA = "zzmarcatresportas";
const RAMO = "zztresportasramo";
const CNPJ = "ZZTRESPORTAS22";
const OUTRO_PORTAL = "https://www.portaldecompraspublicas.com.br/processos/1";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// esperado: o status de Elegibilidade no detalhe (null = sem decisão).
// motivoNoStatus: o balde de exclusoes.porMotivo em GET /api/v1/status.
const CASOS = [
  { nome: "aberto-outro-portal", esperado: null, motivoNoStatus: "no_feed" },
  {
    nome: "credenciamento-sem-prazo",
    modalidade: 12,
    encerramentoEmDias: null,
    esperado: null,
    motivoNoStatus: "no_feed",
  },
  {
    nome: "credenciamento-com-resultado",
    modalidade: 12,
    itens: [{ numeroItem: 1, descricao: "Exames", temResultado: true }],
    esperado: null,
    motivoNoStatus: "no_feed",
  },
  {
    nome: "credenciamento-sem-prazo-abertura-no-futuro",
    modalidade: 12,
    aberturaEmDias: 5,
    encerramentoEmDias: null,
    esperado: "prazo_encerrado",
    motivoNoStatus: "ainda_nao_abriu",
  },
  {
    nome: "credenciamento-abertura-no-futuro",
    modalidade: 12,
    aberturaEmDias: 5,
    esperado: "prazo_encerrado",
    motivoNoStatus: "ainda_nao_abriu",
  },
  {
    nome: "pregao-sem-prazo",
    encerramentoEmDias: null,
    esperado: "nao_confirmado",
    motivoNoStatus: "sem_prazo",
  },
  {
    nome: "pregao-sem-abertura",
    aberturaEmDias: null,
    esperado: null,
    motivoNoStatus: "no_feed",
  },
  {
    nome: "prazo-implausivel",
    abertura: "2024-07-29T15:31:36",
    esperado: "nao_confirmado",
    motivoNoStatus: "prazo_implausivel",
  },
  {
    nome: "com-contrato",
    ato: "contrato",
    esperado: "prazo_encerrado",
    motivoNoStatus: "ato_da_compra",
  },
  {
    nome: "item-com-resultado",
    itens: [{ numeroItem: 1, descricao: "Barras", temResultado: true }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "item_com_resultado",
  },
  {
    nome: "todos-os-itens-cancelados",
    itens: [{ numeroItem: 1, descricao: "Barras", situacaoCompraItem: 3 }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "sem_item_em_andamento",
  },
  {
    nome: "suspensa-no-pncp",
    situacao: 4,
    esperado: "suspensa",
    motivoNoStatus: "situacao_da_compra",
  },
  // Garantia (3 horas): conferido há 4 horas sai da busca, sai de
  // Oportunidades, marca garantia.valida = false no detalhe e entra em
  // sem_conferencia_recente no /api/v1/status.
  {
    nome: "sem-garantia-conferido-ha-4h",
    conferidoHaHoras: 4,
    esperado: null,
    semGarantia: true,
    motivoNoStatus: "sem_conferencia_recente",
  },
  // Confirmação na origem "aceitando" válida garante o edital mesmo com o
  // prazo do PNCP vencido e conferência do PNCP antiga (vale o prazo da origem).
  {
    nome: "origem-aberta-sem-conferencia-recente",
    conferidoHaHoras: 4,
    encerramentoEmDias: -1,
    origem: { fase: "aberta", encerramentoEmDias: 10 },
    esperado: "aberto",
    motivoNoStatus: "no_feed",
  },
  {
    nome: "origem-aberta-abertura-no-futuro-no-pncp",
    aberturaEmDias: 5,
    origem: { fase: "aberta", encerramentoEmDias: 10 },
    esperado: "aberto",
    motivoNoStatus: "no_feed",
  },
  {
    nome: "origem-encerrada-abertura-no-futuro-no-pncp",
    aberturaEmDias: 5,
    origem: { fase: "encerrada", texto: "Encerrado" },
    esperado: "prazo_encerrado",
    motivoNoStatus: "fechou_na_origem",
  },
  {
    nome: "origem-encerrada-divergente",
    origem: { fase: "encerrada", texto: "Homologado" },
    esperado: "prazo_encerrado",
    motivoNoStatus: "fechou_na_origem",
  },
  {
    nome: "origem-suspensa",
    origem: { fase: "suspensa", texto: "Suspenso" },
    esperado: "suspensa",
    motivoNoStatus: "fechou_na_origem",
  },
  // Confirmação na origem vencida (> 7 dias) deixa de valer nos 4 endpoints.
  {
    nome: "origem-encerrada-vencida",
    origem: {
      fase: "encerrada",
      texto: "Homologado",
      voltarIntervalo: "8 days",
    },
    esperado: null,
    motivoOrigemEsperado: "confirmacao_vencida",
    motivoNoStatus: "no_feed",
  },
  // Edital republicado no PNCP após a confirmação invalida a origem nos 4 endpoints.
  {
    nome: "origem-republicada-no-pncp",
    origem: { fase: "encerrada", texto: "Homologado", republicarNoPncp: true },
    esperado: null,
    motivoOrigemEsperado: "republicado_no_pncp",
    motivoNoStatus: "no_feed",
  },
  // No Compras.gov.br, os avisos e o texto do edital também contam.
  {
    nome: "compras-gov-limpo",
    link: COMPRAS_GOV,
    esperado: "aberto",
    motivoNoStatus: "no_feed",
  },
  {
    nome: "compras-gov-aviso-antigo",
    link: COMPRAS_GOV,
    arquivos: [
      {
        titulo: "Aviso de retificação.pdf",
        dataPublicacaoPncp: "2026-10-20T10:00:00",
      },
    ],
    esperado: "aberto",
    motivoNoStatus: "no_feed",
  },
  {
    nome: "compras-gov-aviso-novo",
    link: COMPRAS_GOV,
    arquivos: [
      {
        titulo: "Aviso de retificação.pdf",
        dataPublicacaoPncp: "2026-11-05T10:00:00",
      },
    ],
    esperado: "nao_confirmado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-suspensao-nova",
    link: COMPRAS_GOV,
    arquivos: [
      {
        titulo: "Aviso_de_Suspensao.pdf",
        dataPublicacaoPncp: "2026-11-05T10:00:00",
      },
    ],
    esperado: "suspensa",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-revogacao-antiga",
    link: COMPRAS_GOV,
    arquivos: [
      {
        titulo: "Termo de Revogação.pdf",
        dataPublicacaoPncp: "2026-10-01T10:00:00",
      },
    ],
    esperado: "prazo_encerrado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-pre-analise",
    link: COMPRAS_GOV,
    informacaoComplementar: "Sessão em fase de Pré-Análise das propostas.",
    esperado: "nao_confirmado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-host-maiusculo-com-revogacao",
    link: "HTTPS://CNETMOBILE.ESTALEIRO.SERPRO.GOV.BR/comprasnet-web/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-com-porta-e-revogacao",
    link: "https://www.comprasnet.gov.br:443/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-com-usuario-e-revogacao",
    link: "https://visitante@www.comprasnet.gov.br/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "compras-gov-link-com-espacos-e-revogacao",
    link: "  https://www.comprasnet.gov.br/x ",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
    motivoNoStatus: "aviso_compras_gov",
  },
  {
    nome: "dominio-parecido-com-revogacao",
    link: "https://compras.gov.br.exemplo.com/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: null,
    motivoNoStatus: "no_feed",
  },
];

const SEM_IMPEDIMENTO = [null, "aberto"];

async function buscarJson(caminho) {
  const resposta = await fetch(`${urlDeTeste()}${caminho}`);

  expect(resposta.status).toBe(200);

  return resposta.json();
}

async function limpar() {
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM empresas WHERE cnpj = $1;",
    values: [CNPJ],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function criarCenario() {
  await database.query({
    text: `
      INSERT INTO empresas (cnpj, razao_social, uf_sigla, municipio_nome,
        codigo_ibge, ramos)
      VALUES ($1, 'EMPRESA CONSISTENCIA HTTP LTDA', 'SP', 'São Paulo',
        '3550308', $2);
    `,
    values: [CNPJ, [RAMO]],
  });

  for (const caso of CASOS) {
    const numero = PREFIXO + caso.nome;

    await edital.salvar({
      numeroControlePNCP: numero,
      objetoCompra: `MATERIAL ${MARCA}`,
      informacaoComplementar: caso.informacaoComplementar ?? null,
      modalidadeId: caso.modalidade ?? 6,
      modalidadeNome: "Modalidade de teste",
      situacaoCompraId: caso.situacao ?? 1,
      dataAberturaProposta:
        caso.abertura !== undefined
          ? caso.abertura
          : caso.aberturaEmDias === null
            ? null
            : daquiADias(caso.aberturaEmDias ?? -5),
      dataEncerramentoProposta:
        caso.encerramentoEmDias === null
          ? null
          : daquiADias(caso.encerramentoEmDias ?? 30),
      dataAtualizacao: "2026-11-01T10:00:00",
      dataAtualizacaoGlobal: "2026-11-01T10:00:00",
      linkSistemaOrigem: caso.link ?? OUTRO_PORTAL,
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: {
        ufSigla: "SP",
        municipioNome: "São Paulo",
        codigoIbge: "3550308",
      },
    });

    await database.query({
      text: "UPDATE editais SET ramos = $2 WHERE numero_controle_pncp = $1;",
      values: [numero, [RAMO]],
    });

    if (caso.itens) await item.substituirDoEdital(numero, caso.itens);

    if (caso.arquivos) {
      await arquivo.substituirDoEdital(
        numero,
        caso.arquivos.map((dados, indice) => ({
          sequencialDocumento: indice + 1,
          url: `https://pncp.gov.br/arquivo/${indice + 1}`,
          dataPublicacaoPncp: "2026-11-02T10:00:00",
          ...dados,
        })),
      );
    }

    if (caso.ato) {
      await database.query({
        text: `
          INSERT INTO atos_da_compra (
            numero_controle_pncp, numero_controle_pncp_compra, tipo,
            data_assinatura, fornecedor, cancelado, dados_pncp
          )
          VALUES ($1 || '-ato', $1, $2, '2026-06-08', 'FORNECEDOR', false, '{}');
        `,
        values: [numero, caso.ato],
      });
    }

    if (caso.origem) {
      const {
        fase,
        texto,
        encerramentoEmDias,
        voltarIntervalo,
        republicarNoPncp,
      } = caso.origem;

      await database.query({
        text: `
          INSERT INTO conferencias_na_origem (
            edital_id, conferido_em, plataforma, url, fase, texto, encerramento,
            estado, confirmado_em, valido_ate, tentativa_resultado
          )
          SELECT id, now(), 'portal_de_compras_publicas', $2, $3, $4, $5,
            CASE $3::text WHEN 'aberta' THEN 'aceitando' ELSE 'nao_aceitando' END,
            now(),
            CASE $3::text WHEN 'encerrada' THEN now() + interval '7 days'
              ELSE now() + interval '3 hours' END,
            'confirmado'
          FROM editais WHERE numero_controle_pncp = $1;
        `,
        values: [
          numero,
          OUTRO_PORTAL,
          fase,
          texto ?? "Recebendo propostas",
          encerramentoEmDias === undefined
            ? null
            : daquiADias(encerramentoEmDias),
        ],
      });

      if (voltarIntervalo) {
        await database.query({
          text: `
            UPDATE conferencias_na_origem SET
              conferido_em = conferido_em - $2::interval,
              confirmado_em = confirmado_em - $2::interval,
              valido_ate = valido_ate - $2::interval
            FROM editais
            WHERE editais.id = conferencias_na_origem.edital_id
              AND editais.numero_controle_pncp = $1;
          `,
          values: [numero, voltarIntervalo],
        });
      }

      if (republicarNoPncp) {
        await database.query({
          text: `
            UPDATE editais SET data_atualizacao_global = now() + interval '1 minute'
            WHERE numero_controle_pncp = $1;
          `,
          values: [numero],
        });
      }
    }

    if (caso.conferidoHaHoras !== undefined) {
      await database.query({
        text: `
          UPDATE conferencias
          SET conferido_em = now() - make_interval(hours => $2)
          FROM editais
          WHERE editais.id = conferencias.edital_id
            AND editais.numero_controle_pncp = $1;
        `,
        values: [numero, caso.conferidoHaHoras],
      });
    }
  }
}

function nomeDe(numero) {
  return numero.replace(PREFIXO, "");
}

let statusAntes;
let statusDepois;
let daBusca;
let novas;
let foraDasNovas;
let doDetalhe;

beforeAll(async () => {
  await limpar();
  statusAntes = await buscarJson("/api/v1/status");
  await criarCenario();

  const [busca, lista, status] = await Promise.all([
    buscarJson(
      `/api/v1/editais?palavra=${encodeURIComponent(MARCA)}&por_pagina=50`,
    ),
    buscarJson(`/api/v1/empresas/${CNPJ}/oportunidades?por_pagina=50`),
    buscarJson("/api/v1/status"),
  ]);

  statusDepois = status;
  daBusca = new Map(
    busca.editais.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );
  novas = new Map(
    lista.editais.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );
  foraDasNovas = new Map(
    lista.fora_das_novas.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );

  const { rows } = await database.query({
    text: "SELECT id, numero_controle_pncp FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });

  doDetalhe = new Map();

  for (const linha of rows) {
    doDetalhe.set(
      nomeDe(linha.numero_controle_pncp),
      await buscarJson(`/api/v1/editais/${linha.id}`),
    );
  }
}, 60000);

afterAll(limpar);

describe.each(CASOS.map((caso) => [caso.nome, caso]))("%s", (nome, caso) => {
  const deveEntrarNoFeed =
    !caso.semGarantia && SEM_IMPEDIMENTO.includes(caso.esperado);

  test("GET /api/v1/editais/[id] aplica Elegibilidade, Garantia e validade na origem", () => {
    const detalhe = doDetalhe.get(nome);

    expect(detalhe.elegibilidade?.status ?? null).toBe(caso.esperado);
    expect(detalhe.garantia).toMatchObject({
      valida: deveEntrarNoFeed,
      horas: 3,
    });

    if (caso.motivoOrigemEsperado) {
      expect(detalhe.fase_na_origem).toMatchObject({
        estado: "nao_confirmado",
        motivo: caso.motivoOrigemEsperado,
      });
    }
  });

  test("GET /api/v1/editais concorda com o detalhe em Elegibilidade, Garantia e prazo", () => {
    const naBusca = daBusca.get(nome);

    if (deveEntrarNoFeed) {
      expect(naBusca).toBeDefined();
      expect(naBusca.elegibilidade?.status ?? null).toBe(caso.esperado);
      expect(
        new Date(doDetalhe.get(nome).data_encerramento_proposta ?? 0).getTime(),
      ).toBe(new Date(naBusca.data_encerramento_proposta ?? 0).getTime());
    } else {
      expect(naBusca).toBeUndefined();
    }
  });

  test("GET /api/v1/empresas/[cnpj]/oportunidades recomenda, separa ou omite conforme Garantia e Elegibilidade", () => {
    if (caso.semGarantia) {
      expect(novas.has(nome)).toBe(false);
      expect(foraDasNovas.has(nome)).toBe(false);
    } else if (deveEntrarNoFeed) {
      const oportunidade = novas.get(nome);

      expect(oportunidade).toBeDefined();
      expect(foraDasNovas.has(nome)).toBe(false);
      expect(oportunidade.elegibilidade?.status ?? null).toBe(caso.esperado);
      expect(
        new Date(oportunidade.data_encerramento_proposta ?? 0).getTime(),
      ).toBe(
        new Date(doDetalhe.get(nome).data_encerramento_proposta ?? 0).getTime(),
      );

      if (caso.motivoOrigemEsperado) {
        expect(oportunidade.confirmacao_na_origem).toMatchObject({
          estado: "nao_confirmado",
          motivo: caso.motivoOrigemEsperado,
        });
      }
    } else {
      expect(novas.has(nome)).toBe(false);
      expect(foraDasNovas.get(nome)?.elegibilidade?.status).toBe(caso.esperado);
    }
  });
});

test("GET /api/v1/status conta exatamente os mesmos motivos de exclusão, no_feed e validade da Confirmação na origem", () => {
  const esperadoPorMotivo = {};

  for (const caso of CASOS) {
    esperadoPorMotivo[caso.motivoNoStatus] =
      (esperadoPorMotivo[caso.motivoNoStatus] ?? 0) + 1;
  }

  const antes = statusAntes.qualidade.indicadores.exclusoes;
  const depois = statusDepois.qualidade.indicadores.exclusoes;

  expect(depois.abertosPeloPrazo - antes.abertosPeloPrazo).toBe(CASOS.length);
  expect(depois.noFeed - antes.noFeed).toBe(daBusca.size);
  expect(depois.noFeed - antes.noFeed).toBe(novas.size);

  for (const [motivo, esperado] of Object.entries(esperadoPorMotivo)) {
    const delta =
      (depois.porMotivo[motivo] ?? 0) - (antes.porMotivo[motivo] ?? 0);

    expect([motivo, delta]).toEqual([motivo, esperado]);
  }

  // Validade da Confirmação na origem em /api/v1/status concorda com os demais:
  // 2 aceitando válidas, 3 nao_aceitando válidas (e divergentes), 2 vencidas/republicadas.
  const origemDe = (status) =>
    status.editais.origem.find(
      (linha) => linha.plataforma === "portal_de_compras_publicas",
    ) ?? { aceitando: 0, naoAceitando: 0, naoConfirmado: 0, divergencias: 0 };
  const origemAntes = origemDe(statusAntes);
  const origemDepois = origemDe(statusDepois);

  expect(origemDepois.aceitando - origemAntes.aceitando).toBe(2);
  expect(origemDepois.naoAceitando - origemAntes.naoAceitando).toBe(3);
  expect(origemDepois.naoConfirmado - origemAntes.naoConfirmado).toBe(2);
  expect(origemDepois.divergencias - origemAntes.divergencias).toBe(3);
});

test("a Garantia no detalhe coincide exatamente com aparecer na busca pública e em Oportunidades", () => {
  for (const caso of CASOS) {
    const detalhe = doDetalhe.get(caso.nome);

    expect([detalhe.garantia.valida, caso.nome]).toEqual([
      daBusca.has(caso.nome),
      caso.nome,
    ]);
    expect([detalhe.garantia.valida, caso.nome]).toEqual([
      novas.has(caso.nome),
      caso.nome,
    ]);
  }
});
