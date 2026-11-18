import { execSync } from "node:child_process";
import database from "infra/database.js";

// Precisa do banco (npm run services:up) e do servidor (npm run dev) no ar.
beforeAll(() => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });
}, 30000);

const PREFIXO = "teste-status-";

async function buscarStatus() {
  const resposta = await fetch("http://localhost:3000/api/v1/status");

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

  expect(corpo.dependencias.banco.versao).toBe("17.6");
  expect(corpo.dependencias.banco.conexoesMaximas).toBe(100);
  // Só a conexão da própria consulta: nenhuma ficou aberta para trás.
  expect(corpo.dependencias.banco.conexoesAbertas).toBe(1);
});

test("mostra o total de editais abertos", async () => {
  const antes = await buscarStatus();

  await inserirEdital("prazo-futuro", daquiAHoras(24));
  await inserirEdital("sem-prazo", null);
  await inserirEdital("prazo-vencido", daquiAHoras(-24));

  const depois = await buscarStatus();

  // Edital sem prazo conta como aberto; o vencido não.
  expect(depois.editais.abertos).toBe(antes.editais.abertos + 2);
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
    resumos_gerados: 8,
    resumos_pulados: 120,
    resumos_com_erro: 1,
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
    // 1234 ms em 9 páginas.
    msPorPagina: 137,
    resumosGerados: 8,
    resumosPulados: 120,
    resumosComErro: 1,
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
