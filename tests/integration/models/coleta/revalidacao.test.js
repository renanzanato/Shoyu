const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const pncp = require("../../../../infra/pncp.js");
const coleta = require("../../../../models/coleta.js");
const edital = require("../../../../models/edital.js");
const filtro = require("../../../../models/filtro.js");

// A revalidação consulta no PNCP, um por um, os editais abertos no banco que
// sumiram da listagem de abertos ou estão sem conferência recente.

beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-revalidacao-";
const CNPJ = "11111111000111";

let idsDasRevalidacoes = [];

function compra(sequencial, campos = {}) {
  return {
    numeroControlePNCP: PREFIXO + sequencial,
    anoCompra: 2030,
    sequencialCompra: sequencial,
    objetoCompra: "Objeto revalidado",
    dataAtualizacaoGlobal: "2030-05-01T10:00:00",
    dataEncerramentoProposta: "2030-07-01T10:00:00",
    orgaoEntidade: { cnpj: CNPJ },
    situacaoCompraId: 1,
    situacaoCompraNome: "Divulgada no PNCP",
    ...campos,
  };
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
  await database.query({
    text: "DELETE FROM revalidacoes WHERE id = ANY($1);",
    values: [idsDasRevalidacoes],
  });

  idsDasRevalidacoes = [];
}

beforeEach(limpar);
afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

// O banco de desenvolvimento tem outros editais esperando revalidação: os de
// teste ficam como sumidos e com a conferência mais antiga possível, para
// virem primeiro.
async function deixarParaRevalidar(sequencial, { sumido = true } = {}) {
  await database.query({
    text: `
      UPDATE conferencias
      SET conferido_em = now() - interval '20 years',
          sumiu_da_listagem_em = CASE WHEN $2 THEN now() END
      WHERE edital_id = (SELECT id FROM editais WHERE numero_controle_pncp = $1);
    `,
    values: [PREFIXO + sequencial, sumido],
  });
}

// O PNCP responde pelos editais de teste (`respostas`, pelo sequencial) e
// não acha os outros.
function simularPncp(respostas) {
  jest
    .spyOn(pncp, "buscarCompra")
    .mockImplementation(async ({ cnpj, sequencial }) =>
      cnpj === CNPJ ? (respostas[sequencial] ?? null) : null,
    );
  jest.spyOn(pncp, "buscarItens").mockResolvedValue([]);
  jest.spyOn(pncp, "buscarArquivos").mockResolvedValue([]);
}

async function revalidar(opcoes = {}) {
  const resultado = await coleta.revalidarEstoque({
    limite: 5,
    pausaMs: 0,
    esperar: async () => {},
    ...opcoes,
  });

  idsDasRevalidacoes.push(resultado.revalidacao_id);

  return resultado;
}

async function linha(sequencial) {
  const resultado = await database.query({
    text: `
      SELECT editais.situacao_compra_id, conferencias.sumiu_da_listagem_em
      FROM editais
      JOIN conferencias ON conferencias.edital_id = editais.id
      WHERE numero_controle_pncp = $1;
    `,
    values: [PREFIXO + sequencial],
  });

  return resultado.rows[0];
}

test("atualiza o edital, conta e registra a mudança de situação", async () => {
  await edital.salvar(compra(1));
  await deixarParaRevalidar(1);
  simularPncp({
    1: compra(1, {
      dataAtualizacaoGlobal: "2030-06-01T10:00:00",
      situacaoCompraId: 2,
      situacaoCompraNome: "Revogada",
    }),
  });

  const resultado = await revalidar({ limite: 1 });

  expect(resultado).toMatchObject({
    candidatos: 1,
    atualizados: 1,
    mudaram_de_situacao: 1,
  });
  expect(resultado.mudancas).toEqual([
    {
      numeroControlePNCP: PREFIXO + 1,
      de: expect.objectContaining({ situacaoCompraId: 1, prazo: "aberto" }),
      para: expect.objectContaining({ situacaoCompraId: 2, prazo: "aberto" }),
    },
  ]);

  const registrada = await database.query({
    text: "SELECT * FROM revalidacoes WHERE id = $1;",
    values: [resultado.revalidacao_id],
  });

  expect(registrada.rows[0]).toMatchObject({
    candidatos: 1,
    atualizados: 1,
    mudaram_de_situacao: 1,
  });
  expect(registrada.rows[0].finalizada_em).not.toBeNull();
  expect(registrada.rows[0].detalhes.mudancas).toHaveLength(1);

  expect((await linha(1)).situacao_compra_id).toBe(2);
  // Conferido agora: não está mais sumido.
  expect((await linha(1)).sumiu_da_listagem_em).toBeNull();
});

test("edital igual no PNCP: inalterado, sem mudança de situação", async () => {
  await edital.salvar(compra(1));
  await deixarParaRevalidar(1);
  simularPncp({ 1: compra(1) });

  const resultado = await revalidar({ limite: 1 });

  expect(resultado).toMatchObject({
    inalterados: 1,
    mudaram_de_situacao: 0,
  });
});

test("prazo que já venceu no PNCP conta como mudança", async () => {
  // O banco ainda acha que está aberto; o PNCP diz que encerrou ontem.
  await edital.salvar(compra(1));
  await deixarParaRevalidar(1);
  const ontem = new Date(Date.now() - 24 * 3600 * 1000)
    .toISOString()
    .slice(0, 19);
  simularPncp({
    1: compra(1, {
      dataAtualizacaoGlobal: "2030-06-01T10:00:00",
      dataEncerramentoProposta: ontem,
    }),
  });

  const resultado = await revalidar({ limite: 1 });

  expect(resultado.mudaram_de_situacao).toBe(1);
  expect(resultado.mudancas[0].para.prazo).toBe("encerrado");
});

test("os que sumiram da listagem vêm antes dos só sem conferência recente", async () => {
  await edital.salvar(compra(1));
  await edital.salvar(compra(2));
  await deixarParaRevalidar(1, { sumido: false });
  await deixarParaRevalidar(2, { sumido: true });

  const candidatos = await edital.candidatosARevalidacao({
    limite: 1,
    horas: 3,
  });

  expect(candidatos[0]).toMatchObject({
    numeroControlePNCP: PREFIXO + 2,
    sumiuDaListagem: true,
  });
});

test("sumido conferido há pouco também é candidato", async () => {
  await edital.salvar(compra(1));
  await database.query({
    text: `
      UPDATE conferencias SET sumiu_da_listagem_em = now()
      WHERE edital_id = (SELECT id FROM editais WHERE numero_controle_pncp = $1);
    `,
    values: [PREFIXO + 1],
  });

  const candidatos = await edital.candidatosARevalidacao({
    limite: 1000,
    horas: 3,
  });

  expect(candidatos.map((c) => c.numeroControlePNCP)).toContain(PREFIXO + 1);
});

test("o PNCP não acha o edital: conta como ausente e não muda o banco", async () => {
  await edital.salvar(compra(1));
  await deixarParaRevalidar(1);
  simularPncp({});

  const resultado = await revalidar({ limite: 1 });

  expect(resultado).toMatchObject({ ausentes: 1, atualizados: 0 });
  expect((await linha(1)).sumiu_da_listagem_em).not.toBeNull();
});

test("sem `horas`, usa a janela de garantia do filtro", async () => {
  const espiao = jest.spyOn(edital, "candidatosARevalidacao");
  simularPncp({});

  await revalidar({ limite: 0 });

  expect(espiao).toHaveBeenCalledWith({
    limite: 0,
    horas: filtro.HORAS_DE_GARANTIA,
  });
});

test("a última revalidação aparece no status", async () => {
  await edital.salvar(compra(1));
  await deixarParaRevalidar(1);
  simularPncp({ 1: compra(1) });

  await revalidar({ limite: 1 });

  expect(await coleta.ultimaRevalidacao()).toMatchObject({
    candidatos: 1,
    inalterados: 1,
    mudaramDeSituacao: 0,
  });
});
