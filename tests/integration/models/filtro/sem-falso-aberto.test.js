const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const arquivo = require("../../../../models/arquivo.js");
const filtro = require("../../../../models/filtro.js");

// A busca geral (GET /api/v1/editais) não pode mostrar como aberto o que o
// PNCP já diz que não está. Casos da amostra de 19/11/2026
// (docs/qualidade-do-feed/README.md): todos com o prazo de proposta no
// futuro, que era tudo o que a busca conferia.

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 30000);

afterAll(limpar);

const PREFIXO = "teste-sem-falso-aberto-";
// Palavra que só existe nos editais deste teste.
const MARCA = "zzmarcasemfalsoaberto";
const OUTRO_PORTAL = "https://www.portaldecompraspublicas.com.br/processos/1";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

const EDITAIS = [
  { nome: "aberto" },
  {
    nome: "abertura-no-futuro",
    aberturaEmDias: 5,
    encerramentoEmDias: 30,
  },
  // Classe C da amostra: revogada, anulada ou suspensa no próprio PNCP.
  { nome: "revogada", situacao: 2 },
  { nome: "anulada", situacao: 3 },
  { nome: "suspensa", situacao: 4 },
  // Classe A: a disputa já aconteceu (item com resultado no PNCP).
  {
    nome: "ja-disputado",
    itens: [
      { numeroItem: 1, descricao: "Barras", temResultado: true },
      { numeroItem: 2, descricao: "Tarugos", temResultado: false },
    ],
  },
  // Classe B: pregão de 2024 com o fim do prazo em 2027.
  { nome: "data-errada", abertura: "2024-07-29T15:31:36" },
  // No credenciamento o órgão credencia enquanto o edital segue aberto:
  // item com resultado não quer dizer que acabou.
  {
    nome: "credenciamento-com-resultado",
    modalidade: 12,
    itens: [{ numeroItem: 1, descricao: "Exames", temResultado: true }],
  },
  // Todos os itens cancelados, desertos ou fracassados.
  {
    nome: "itens-cancelados",
    itens: [
      { numeroItem: 1, descricao: "Barras", situacaoCompraItem: 3 },
      { numeroItem: 2, descricao: "Tarugos", situacaoCompraItem: 4 },
    ],
  },
  // Um item ainda em andamento: segue.
  {
    nome: "um-item-em-andamento",
    itens: [
      { numeroItem: 1, descricao: "Barras", situacaoCompraItem: 3 },
      { numeroItem: 2, descricao: "Tarugos", situacaoCompraItem: 1 },
    ],
  },
  // Pregão sem link para a plataforma de origem, com um aviso novo: fora
  // do Compras.gov.br, os avisos não entram na decisão.
  {
    nome: "pregao-sem-link",
    link: null,
    arquivos: [
      {
        titulo: "Aviso de retificação.pdf",
        dataPublicacaoPncp: "2026-11-05T10:00:00",
      },
    ],
  },
  // Pregão do Compras.gov.br com aviso de revogação, com a situação ainda
  // "divulgada" no PNCP.
  {
    nome: "compras-gov-aviso-de-revogacao",
    link: COMPRAS_GOV,
    arquivos: [{ titulo: "Aviso de Revogação do Pregão 12-2026.pdf" }],
  },
  // Sem conferência recente no PNCP não há garantia (models/coleta.js).
  { nome: "conferido-ha-2-horas", conferidoHaHoras: 2 },
  { nome: "conferido-ha-4-horas", conferidoHaHoras: 4 },
  // A fase lida na plataforma de origem (models/conferencia-na-origem.js).
  {
    nome: "origem-encerrada",
    origem: { fase: "encerrada", texto: "Cancelado" },
  },
  { nome: "origem-suspensa", origem: { fase: "suspensa", texto: "SUSPENSO" } },
  {
    nome: "origem-aberta-prazo-impossivel",
    abertura: "2024-07-29T15:31:36",
    origem: { fase: "aberta", encerramentoEmDias: 5 },
  },
  {
    nome: "origem-aberta-prazo-do-pncp-vencido",
    encerramentoEmDias: -1,
    origem: { fase: "aberta", encerramentoEmDias: 2 },
  },
  {
    nome: "origem-aberta-prazo-da-origem-vencido",
    origem: { fase: "aberta", encerramentoEmDias: -1 },
  },
  {
    nome: "origem-aberta-sem-conferencia-no-pncp",
    conferidoHaHoras: 4,
    origem: { fase: "aberta", encerramentoEmDias: 5 },
  },
  // Encerrada na origem vale 7 dias: uma consulta que falhe depois não
  // devolve o edital ao feed. Passados os 7 dias, decide o PNCP.
  {
    nome: "origem-encerrada-ha-4-horas",
    origem: { fase: "encerrada", texto: "Cancelado", haHoras: 4 },
  },
  {
    nome: "origem-encerrada-ha-8-dias",
    origem: { fase: "encerrada", texto: "Cancelado", haHoras: 8 * 24 },
  },
  // Aberta na origem vale 3 horas; depois, decide o PNCP.
  {
    nome: "origem-aberta-ha-4-horas",
    origem: { fase: "aberta", encerramentoEmDias: 5, haHoras: 4 },
  },
  { nome: "origem-desconhecida", origem: { fase: "desconhecida" } },
  // Contrato ou ata que o PNCP liga à compra (tabela atos_da_compra).
  { nome: "com-contrato", ato: { tipo: "contrato" } },
  { nome: "com-ata", ato: { tipo: "ata" } },
  { nome: "com-ata-cancelada", ato: { tipo: "ata", cancelado: true } },
  {
    nome: "credenciamento-com-contrato",
    modalidade: 12,
    ato: { tipo: "contrato" },
  },
];

async function criarEditais() {
  for (const dados of EDITAIS) {
    const numero = PREFIXO + dados.nome;

    await edital.salvar({
      numeroControlePNCP: numero,
      objetoCompra: `OBJETO ${MARCA}`,
      modalidadeId: dados.modalidade ?? 6,
      modalidadeNome: "Modalidade de teste",
      situacaoCompraId: dados.situacao ?? 1,
      dataAberturaProposta:
        dados.aberturaEmDias !== undefined
          ? daquiADias(dados.aberturaEmDias)
          : (dados.abertura ?? daquiADias(-5)),
      dataEncerramentoProposta: daquiADias(dados.encerramentoEmDias ?? 30),
      dataAtualizacaoGlobal: "2026-11-01T10:00:00",
      linkSistemaOrigem: dados.link === undefined ? OUTRO_PORTAL : dados.link,
      anoCompra: 2026,
      sequencialCompra: 1,
      orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
      unidadeOrgao: { ufSigla: "SP", municipioNome: "São Paulo" },
    });

    if (dados.itens) await item.substituirDoEdital(numero, dados.itens);

    if (dados.arquivos) {
      await arquivo.substituirDoEdital(
        numero,
        dados.arquivos.map((dadosDoArquivo, indice) => ({
          sequencialDocumento: indice + 1,
          url: `https://pncp.gov.br/arquivo/${indice + 1}`,
          dataPublicacaoPncp: "2026-11-02T10:00:00",
          ...dadosDoArquivo,
        })),
      );
    }

    if (dados.ato) {
      await database.query({
        text: `
          INSERT INTO atos_da_compra (
            numero_controle_pncp, numero_controle_pncp_compra, tipo,
            data_assinatura, fornecedor, cancelado, dados_pncp
          )
          VALUES ($1 || '-ato', $1, $2, '2026-06-08', 'FORNECEDOR', $3, '{}');
        `,
        values: [numero, dados.ato.tipo, dados.ato.cancelado ?? false],
      });
    }

    if (dados.origem) {
      const { fase, texto, encerramentoEmDias, haHoras = 0 } = dados.origem;

      await database.query({
        text: `
          -- A confirmação, com a validade de models/confirmacao-na-origem.js
          -- (aberta e suspensa 3 h, encerrada 7 dias).
          INSERT INTO conferencias_na_origem (
            edital_id, conferido_em, plataforma, url, fase, texto, encerramento,
            estado, confirmado_em, valido_ate, tentativa_resultado
          )
          SELECT id, momento, 'portal_de_compras_publicas', $3, $4, $5, $6,
            CASE $4::text WHEN 'aberta' THEN 'aceitando'
              WHEN 'desconhecida' THEN 'nao_confirmado' ELSE 'nao_aceitando' END,
            CASE WHEN $4::text <> 'desconhecida' THEN momento END,
            CASE $4::text WHEN 'encerrada' THEN momento + interval '7 days'
              WHEN 'desconhecida' THEN NULL ELSE momento + interval '3 hours' END,
            CASE WHEN $4::text <> 'desconhecida' THEN 'confirmado'
              ELSE 'fase_desconhecida' END
          FROM editais, (SELECT now() - make_interval(hours => $2) AS momento) m
          WHERE numero_controle_pncp = $1;
        `,
        values: [
          numero,
          haHoras,
          OUTRO_PORTAL,
          fase,
          texto ?? (fase === "aberta" ? "Recebendo propostas" : null),
          encerramentoEmDias === undefined
            ? null
            : daquiADias(encerramentoEmDias),
        ],
      });
    }

    if (dados.conferidoHaHoras !== undefined) {
      await database.query({
        text: `
          UPDATE conferencias
          SET conferido_em = now() - make_interval(hours => $2)
          FROM editais
          WHERE editais.id = conferencias.edital_id
            AND editais.numero_controle_pncp = $1;
        `,
        values: [numero, dados.conferidoHaHoras],
      });
    }
  }
}

async function limpar() {
  await database.query({
    text: "DELETE FROM atos_da_compra WHERE numero_controle_pncp_compra LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function buscar() {
  return filtro.buscar(filtro.validar({ palavra: MARCA }));
}

function porNome(resultado) {
  return Object.fromEntries(
    resultado.editais.map((encontrado) => [
      encontrado.numero_controle_pncp.replace(PREFIXO, ""),
      encontrado,
    ]),
  );
}

test("só aparece o que o Shoyu garante que está aberto, também no total", async () => {
  const resultado = await buscar();

  expect(Object.keys(porNome(resultado)).sort()).toEqual([
    "aberto",
    "com-ata-cancelada",
    "conferido-ha-2-horas",
    "credenciamento-com-contrato",
    "credenciamento-com-resultado",
    "origem-aberta-ha-4-horas",
    "origem-aberta-prazo-do-pncp-vencido",
    "origem-aberta-prazo-impossivel",
    "origem-aberta-sem-conferencia-no-pncp",
    "origem-desconhecida",
    "origem-encerrada-ha-8-dias",
    "pregao-sem-link",
    "um-item-em-andamento",
  ]);
  expect(resultado.total).toBe(13);
});

test("aberta na origem: a plataforma é a fonte, com o prazo dela", async () => {
  const editais = porNome(await buscar());

  expect(
    editais["origem-aberta-prazo-do-pncp-vencido"].elegibilidade,
  ).toMatchObject({
    status: "aberto",
    fonte: { nome: "Portal de Compras Públicas", link: OUTRO_PORTAL },
    motivo: expect.stringMatching(/vale o prazo da plataforma/),
  });
  expect(editais["origem-desconhecida"].elegibilidade).toBeNull();
});

test("aberta na origem há mais de 3 horas: decide o PNCP, sem dizer que a plataforma confirmou", async () => {
  const editais = porNome(await buscar());
  const vencida = editais["origem-aberta-ha-4-horas"];

  expect(vencida.elegibilidade).toBeNull();
  // O prazo mostrado volta a ser o do PNCP (daqui a 30 dias), não o da
  // plataforma (5 dias).
  expect(
    new Date(vencida.data_encerramento_proposta).getTime(),
  ).toBeGreaterThan(Date.now() + 10 * 24 * 60 * 60 * 1000);
});

test("aberta na origem: o prazo mostrado é o da plataforma, não o do PNCP", async () => {
  const editais = porNome(await buscar());
  const prazo =
    editais["origem-aberta-prazo-do-pncp-vencido"].data_encerramento_proposta;

  // O PNCP diz ontem; a plataforma, daqui a 2 dias.
  expect(new Date(prazo).getTime()).toBeGreaterThan(
    Date.now() + 1.9 * 24 * 60 * 60 * 1000,
  );
});

test("só aparece o que foi conferido no PNCP nas últimas 3 horas", async () => {
  const nomes = Object.keys(porNome(await buscar()));

  expect(nomes).toContain("conferido-ha-2-horas");
  expect(nomes).not.toContain("conferido-ha-4-horas");
});

test("abertura no futuro não aparece na busca", async () => {
  const nomes = Object.keys(porNome(await buscar()));

  expect(nomes).not.toContain("abertura-no-futuro");
});

test("nenhum edital da busca manda conferir no portal, nem vem fechado", async () => {
  const resultado = await buscar();

  for (const encontrado of resultado.editais) {
    expect([null, "aberto"]).toContain(
      encontrado.elegibilidade?.status ?? null,
    );
  }
});
