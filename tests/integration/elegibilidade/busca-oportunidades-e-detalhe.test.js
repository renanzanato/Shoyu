const { execSync } = require("node:child_process");
const database = require("../../../infra/database.js");
const arquivo = require("../../../models/arquivo.js");
const edital = require("../../../models/edital.js");
const filtro = require("../../../models/filtro.js");
const item = require("../../../models/item.js");
const oportunidade = require("../../../models/oportunidade.js");

// A mesma regra de elegibilidade aparece em três lugares: a busca (SQL em
// models/filtro.js), Novas oportunidades (models/oportunidade.js, em JS) e o
// detalhe (models/edital.js). Para cada caso abaixo, os três precisam
// concordar:
// - a busca mostra o edital só se a decisão é null ou "aberto";
// - Novas oportunidades o recomenda só nesses casos, e o resto vai para
//   "fora das novas" com o mesmo status do detalhe;
// - o detalhe dá o mesmo status que a busca.

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
  await criarEditais();
}, 60000);

afterAll(limpar);

const PREFIXO = "teste-tres-portas-";
const MARCA = "zzmarcatresportas";
const RAMO = "zztresportasramo";
const OUTRO_PORTAL = "https://www.portaldecompraspublicas.com.br/processos/1";
const COMPRAS_GOV =
  "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/public/compras/acompanhamento-compra?compra=1";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// esperado: o status que o detalhe precisa dar (null = sem decisão).
const CASOS = [
  { nome: "aberto-outro-portal", esperado: null },
  {
    nome: "credenciamento-sem-prazo",
    modalidade: 12,
    encerramentoEmDias: null,
    esperado: null,
  },
  // Sem prazo de fim, mas o recebimento ainda nem começou.
  {
    nome: "credenciamento-sem-prazo-abertura-no-futuro",
    modalidade: 12,
    aberturaEmDias: 5,
    encerramentoEmDias: null,
    esperado: "prazo_encerrado",
  },
  {
    nome: "credenciamento-abertura-no-futuro",
    modalidade: 12,
    aberturaEmDias: 5,
    esperado: "prazo_encerrado",
  },
  {
    nome: "pregao-sem-prazo",
    encerramentoEmDias: null,
    esperado: "nao_confirmado",
  },
  {
    nome: "pregao-sem-abertura",
    aberturaEmDias: null,
    esperado: null,
  },
  {
    nome: "origem-aberta-abertura-no-futuro-no-pncp",
    aberturaEmDias: 5,
    origem: { fase: "aberta", encerramentoEmDias: 10 },
    esperado: "aberto",
  },
  {
    nome: "origem-encerrada-abertura-no-futuro-no-pncp",
    aberturaEmDias: 5,
    origem: { fase: "encerrada", texto: "Encerrado" },
    esperado: "prazo_encerrado",
  },
  {
    nome: "origem-suspensa",
    origem: { fase: "suspensa", texto: "Suspenso" },
    esperado: "suspensa",
  },
  { nome: "suspensa-no-pncp", situacao: 4, esperado: "suspensa" },
  // No Compras.gov.br, os avisos e o texto do edital também contam.
  { nome: "compras-gov-limpo", link: COMPRAS_GOV, esperado: "aberto" },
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
  },
  {
    nome: "compras-gov-pre-analise",
    link: COMPRAS_GOV,
    informacaoComplementar: "Sessão em fase de Pré-Análise das propostas.",
    esperado: "nao_confirmado",
  },
  // Mesma plataforma com outra grafia do link: o escopo não pode mudar.
  {
    nome: "compras-gov-host-maiusculo-com-revogacao",
    link: "HTTPS://CNETMOBILE.ESTALEIRO.SERPRO.GOV.BR/comprasnet-web/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
  },
  {
    nome: "compras-gov-com-porta-e-revogacao",
    link: "https://www.comprasnet.gov.br:443/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
  },
  {
    nome: "compras-gov-com-usuario-e-revogacao",
    link: "https://visitante@www.comprasnet.gov.br/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
  },
  {
    nome: "compras-gov-link-com-espacos-e-revogacao",
    link: "  https://www.comprasnet.gov.br/x ",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: "prazo_encerrado",
  },
  // Domínio parecido não é o Compras.gov.br: o aviso não decide.
  {
    nome: "dominio-parecido-com-revogacao",
    link: "https://compras.gov.br.exemplo.com/x",
    arquivos: [{ titulo: "Aviso de revogação.pdf" }],
    esperado: null,
  },
  {
    nome: "todos-os-itens-cancelados",
    itens: [{ numeroItem: 1, descricao: "Barras", situacaoCompraItem: 3 }],
    esperado: "prazo_encerrado",
  },
];

const SEM_IMPEDIMENTO = [null, "aberto"];

async function criarEditais() {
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
        caso.aberturaEmDias === null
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

    if (caso.origem) {
      const { fase, texto, encerramentoEmDias } = caso.origem;

      await database.query({
        text: `
          -- A confirmação, com a validade de models/confirmacao-na-origem.js.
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
    }
  }
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

function nomeDe(numero) {
  return numero.replace(PREFIXO, "");
}

let daBusca;
let novas;
let foraDasNovas;
let doDetalhe;

beforeAll(async () => {
  const busca = await filtro.buscar(filtro.validar({ palavra: MARCA }), {
    porPagina: 100,
  });

  daBusca = new Map(
    busca.editais.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );

  const lista = await oportunidade.listar(
    {
      uf_sigla: "SP",
      codigo_ibge: "3550308",
      ramos: [RAMO],
      palavras_chave: [],
      ufs_de_interesse: [],
    },
    { porPagina: 100 },
  );

  novas = new Map(
    lista.editais.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );
  foraDasNovas = new Map(
    lista.foraDasNovas.map((e) => [nomeDe(e.numero_controle_pncp), e]),
  );

  const { rows } = await database.query({
    text: "SELECT id, numero_controle_pncp FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });

  doDetalhe = new Map();

  for (const linha of rows) {
    doDetalhe.set(
      nomeDe(linha.numero_controle_pncp),
      await edital.buscarPorId(linha.id),
    );
  }
}, 60000);

describe.each(CASOS.map((caso) => [caso.nome, caso]))("%s", (nome, caso) => {
  test("o detalhe dá o status esperado", () => {
    expect(doDetalhe.get(nome).elegibilidade?.status ?? null).toBe(
      caso.esperado,
    );
  });

  test("a busca mostra só o que não tem impedimento, com o mesmo status", () => {
    const naBusca = daBusca.get(nome);

    if (SEM_IMPEDIMENTO.includes(caso.esperado)) {
      expect(naBusca).toBeDefined();
      expect(naBusca.elegibilidade?.status ?? null).toBe(caso.esperado);
    } else {
      expect(naBusca).toBeUndefined();
    }
  });

  test("Novas oportunidades recomenda ou separa com o mesmo status", () => {
    if (SEM_IMPEDIMENTO.includes(caso.esperado)) {
      expect(novas.has(nome)).toBe(true);
      expect(foraDasNovas.has(nome)).toBe(false);
    } else {
      expect(novas.has(nome)).toBe(false);
      expect(foraDasNovas.get(nome)?.elegibilidade?.status).toBe(caso.esperado);
    }
  });

  test("o prazo do detalhe é o mesmo da busca", () => {
    const naBusca = daBusca.get(nome);

    if (!naBusca) return;

    expect(
      new Date(doDetalhe.get(nome).data_encerramento_proposta ?? 0).getTime(),
    ).toBe(new Date(naBusca.data_encerramento_proposta ?? 0).getTime());
  });
});

test("o detalhe só convida a ir à plataforma quando a busca mostraria", () => {
  for (const caso of CASOS) {
    const status = doDetalhe.get(caso.nome).elegibilidade?.status ?? null;

    expect([SEM_IMPEDIMENTO.includes(status), caso.nome]).toEqual([
      daBusca.has(caso.nome),
      caso.nome,
    ]);
  }
});
