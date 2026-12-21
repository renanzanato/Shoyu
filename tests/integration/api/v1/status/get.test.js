import { urlDeTeste } from "tests/ambiente.js";
import database from "infra/database.js";
import capacidades from "tests/capacidades.js";

const PREFIXO = "teste-status-";

async function buscarStatus() {
  const resposta = await fetch(`${urlDeTeste()}/api/v1/status`);

  expect(resposta.status).toBe(200);

  return resposta.json();
}

async function inserirEdital(nome, prazo) {
  await database.query({
    text: `
      INSERT INTO editais
        (numero_controle_pncp, data_encerramento_proposta, dados_pncp)
      VALUES ($1, $2, '{}');
    `,
    values: [PREFIXO + nome, prazo],
  });
}

let idsDasColetasDeTeste = [];

async function inserirColeta(campos) {
  const colunas = Object.keys(campos);
  const posicoes = colunas.map((_, indice) => `$${indice + 1}`);

  const resultado = await database.query({
    text: `
      INSERT INTO coletas (${colunas.join(", ")})
      VALUES (${posicoes.join(", ")})
      RETURNING id;
    `,
    values: Object.values(campos),
  });

  idsDasColetasDeTeste.push(resultado.rows[0].id);
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });

  await database.query({
    text: "DELETE FROM coletas WHERE id = ANY($1);",
    values: [idsDasColetasDeTeste],
  });

  idsDasColetasDeTeste = [];
}

beforeEach(limpar);
afterEach(limpar);

function daquiAHoras(horas) {
  return new Date(Date.now() + horas * 60 * 60 * 1000);
}

test("GET /api/v1/status mostra a versão do Postgres e as conexões abertas", async () => {
  const corpo = await buscarStatus();

  const atualizadoEm = new Date(corpo.atualizadoEm).toISOString();
  expect(corpo.atualizadoEm).toBe(atualizadoEm);

  expect(corpo.dependencias.banco.versao).toMatch(/^\d+\.\d+$/);
  expect(corpo.dependencias.banco.conexoesMaximas).toBeGreaterThan(0);
  // Só a conexão da própria consulta: nenhuma ficou aberta para trás.
  expect(corpo.dependencias.banco.conexoesAbertas).toBe(1);
  expect(corpo.dependencias.banco.tamanhoMb).toBeGreaterThan(0);
  expect(corpo.dependencias.banco.tabelasMaiores.length).toBeGreaterThan(0);
  expect(corpo.dependencias.banco.tabelasMaiores[0]).toHaveProperty("tabela");
  expect(corpo.dependencias.banco.tabelasMaiores[0].mb).toBeGreaterThanOrEqual(
    0,
  );
});

// Só com o Postgres do compose (npm run services:up): não mascara banco local.
const testeComPostgresDoCompose = capacidades.postgresCompose
  ? test
  : test.skip;

testeComPostgresDoCompose(
  "GET /api/v1/status: imagem do Postgres no Docker (compose)",
  async () => {
    const corpo = await buscarStatus();

    expect(corpo.dependencias.banco.versao).toBe(
      capacidades.postgresComposeVersao,
    );
    expect(corpo.dependencias.banco.conexoesMaximas).toBe(100);
  },
);

test("mostra o total de editais abertos", async () => {
  const antes = await buscarStatus();

  await inserirEdital("prazo-futuro", daquiAHoras(24));
  await inserirEdital("sem-prazo", null);
  await inserirEdital("prazo-vencido", daquiAHoras(-24));

  const depois = await buscarStatus();

  // Edital sem prazo conta como aberto; o vencido não.
  expect(depois.editais.abertos).toBe(antes.editais.abertos + 2);
});

test("mostra quantos abertos têm garantia: conferidos no PNCP nas últimas 3 horas", async () => {
  const antes = await buscarStatus();

  await inserirEdital("conferido-agora", daquiAHoras(24));
  await inserirEdital("conferido-ha-4-horas", daquiAHoras(24));
  await inserirEdital("nunca-conferido", daquiAHoras(24));
  await database.query({
    text: `
      INSERT INTO conferencias (edital_id, conferido_em)
      SELECT id,
        CASE WHEN numero_controle_pncp = $1 THEN now()
          ELSE now() - interval '4 hours' END
      FROM editais
      WHERE numero_controle_pncp IN ($1, $2);
    `,
    values: [PREFIXO + "conferido-agora", PREFIXO + "conferido-ha-4-horas"],
  });

  const depois = await buscarStatus();

  expect(depois.editais.horasDeGarantia).toBe(3);
  expect(depois.editais.abertos).toBe(antes.editais.abertos + 3);
  // Se a coleta parar, este número cai e a busca mostra menos: dado velho
  // não é apresentado como garantido.
  expect(depois.editais.comGarantia).toBe(antes.editais.comGarantia + 1);
  expect(depois.editais.semGarantia).toBeGreaterThanOrEqual(2);
  expect(Array.isArray(depois.editais.plataformas)).toBe(true);
});

test("mostra a data e o resultado da última coleta", async () => {
  // Datas no futuro para serem as mais recentes mesmo com coletas de verdade
  // no banco.
  const iniciadaEm = daquiAHoras(2);
  const finalizadaEm = daquiAHoras(3);

  await inserirColeta({ iniciada_em: daquiAHoras(1), novos: 999 });
  await inserirColeta({
    iniciada_em: iniciadaEm,
    finalizada_em: finalizadaEm,
    duracao_ms: 1234,
    total_paginas: 10,
    paginas_coletadas: 9,
    novos: 5,
    atualizados: 4,
    inalterados: 3,
    itens: 40,
    arquivos: 7,
    erros: 1,
    interrompida: false,
    modo: "incremental",
    data_inicial: "2026-11-16",
    data_final: "2026-11-17",
    total_registros: 600,
    ignorados: 300,
    chamadas: 30,
    recusas_429: 2,
    tempos_esgotados: 1,
  });

  const corpo = await buscarStatus();

  expect(corpo.ultimaColeta).toEqual({
    iniciadaEm: iniciadaEm.toISOString(),
    finalizadaEm: finalizadaEm.toISOString(),
    situacao: "finalizada",
    duracaoMs: 1234,
    totalPaginas: 10,
    paginasColetadas: 9,
    novos: 5,
    atualizados: 4,
    inalterados: 3,
    itens: 40,
    arquivos: 7,
    erros: 1,
    modo: "incremental",
    dataInicial: "2026-11-16",
    dataFinal: "2026-11-17",
    totalRegistros: 600,
    ignorados: 300,
    chamadas: 30,
    recusas429: 2,
    temposEsgotados: 1,
    // A coleta inserida não preenche a reconciliação: valem os padrões.
    obsoletos: 0,
    sumidos: null,
    atrasoMedioS: 0,
    atrasoMaximoS: null,
    // 1234 ms em 9 páginas.
    msPorPagina: 137,
  });
});

test("coleta sem página coletada não tem tempo por página", async () => {
  await inserirColeta({ iniciada_em: daquiAHoras(1) });

  expect((await buscarStatus()).ultimaColeta).toMatchObject({
    modo: "completa",
    dataInicial: null,
    msPorPagina: null,
  });
});

test("a situação da última coleta diz se ela terminou", async () => {
  await inserirColeta({ iniciada_em: daquiAHoras(1) });
  expect((await buscarStatus()).ultimaColeta).toMatchObject({
    situacao: "em_andamento",
    finalizadaEm: null,
  });

  await inserirColeta({
    iniciada_em: daquiAHoras(2),
    finalizada_em: daquiAHoras(3),
    interrompida: true,
  });
  expect((await buscarStatus()).ultimaColeta.situacao).toBe("interrompida");
});

test("mostra a qualidade do feed: indicadores, alertas e limiares (issue #6)", async () => {
  // Uma coleta íntegra que terminou há 4 horas: a coleta está atrasada.
  await inserirColeta({
    iniciada_em: daquiAHoras(-4.1),
    finalizada_em: daquiAHoras(-4),
    modo: "incremental",
  });

  const { qualidade } = await buscarStatus();

  expect(qualidade.indicadores).toMatchObject({
    coleta: {
      ultimaIntegra: { modo: "incremental", atrasoS: expect.any(Number) },
      seguidasSemIntegra: expect.any(Number),
    },
    exclusoes: {
      abertosPeloPrazo: expect.any(Number),
      noFeed: expect.any(Number),
      porMotivo: expect.objectContaining({
        sem_conferencia_recente: expect.any(Number),
      }),
    },
    origem: {
      confirmados: expect.any(Number),
      divergencias: expect.any(Number),
    },
  });
  expect(Array.isArray(qualidade.indicadores.cobertura)).toBe(true);
  expect(qualidade.limiares.atrasoCriticoS).toBe(3 * 60 * 60);
  expect(qualidade.alertas).toContainEqual(
    expect.objectContaining({
      codigo: "coleta_atrasada",
      nivel: "critico",
      procedimento: "docs/monitoramento.md#coleta-atrasada",
    }),
  );
});
