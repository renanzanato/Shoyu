const { execSync } = require("node:child_process");
const database = require("../../../../infra/database.js");
const ia = require("../../../../infra/ia.js");
const edital = require("../../../../models/edital.js");
const item = require("../../../../models/item.js");
const resumo = require("../../../../models/resumo.js");

// Precisa do banco no ar (npm run services:up).
beforeAll(async () => {
  execSync("npm run migrations:up", { encoding: "utf8", stdio: "pipe" });

  await limpar();
}, 30000);

afterEach(async () => {
  jest.restoreAllMocks();
  await limpar();
});

const PREFIXO = "teste-resumo-";

function daquiADias(dias) {
  return new Date(Date.now() + dias * 24 * 60 * 60 * 1000).toISOString();
}

// Salva um edital com itens e detalhes coletados, pronto para o resumo.
async function criarEdital(nome, campos = {}) {
  const numero = PREFIXO + nome;

  await edital.salvar({
    numeroControlePNCP: numero,
    objetoCompra: "Aquisição de luvas de procedimento",
    dataEncerramentoProposta: daquiADias(10),
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
    anoCompra: 2026,
    sequencialCompra: 1,
    valorTotalEstimado: 15000.5,
    orgaoEntidade: { cnpj: "46374500000194", razaoSocial: "ÓRGÃO DE TESTE" },
    unidadeOrgao: { ufSigla: "SP", municipioNome: "Campinas" },
    ...campos,
  });
  await item.substituirDoEdital(numero, [
    {
      numeroItem: 1,
      descricao: "Luva de procedimento M",
      quantidade: 1000,
      unidadeMedida: "Caixa",
    },
  ]);
  await edital.marcarDetalhesColetados(numero);

  return numero;
}

async function limpar() {
  await database.query({
    text: "DELETE FROM editais WHERE numero_controle_pncp LIKE $1;",
    values: [PREFIXO + "%"],
  });
}

async function lerResumo(numero) {
  const resultado = await database.query({
    text: `
      SELECT resumo, resumo_gerado_em, resumo_modelo, resumo_hash
      FROM editais WHERE numero_controle_pncp = $1;
    `,
    values: [numero],
  });

  return resultado.rows[0];
}

const RESPOSTA_VALIDA = {
  o_que_compra: "Luvas de procedimento para a rede municipal.",
  quantidade_principal: "1000 caixas de luva M",
};

// Simula a IA: cada chamada usa a próxima resposta da lista (um objeto é a
// resposta; um Error é lançado).
function simularIa(...respostas) {
  let chamada = 0;

  return jest.spyOn(ia, "gerarJson").mockImplementation(async () => {
    const resposta = respostas[Math.min(chamada++, respostas.length - 1)];

    if (resposta instanceof Error) throw resposta;

    return { dados: resposta, modelo: "modelo-de-teste" };
  });
}

// gerarPendentes só nos editais deste teste, sem esperar de verdade, com a
// IA "configurada" (os testes não têm a chave; ver tests/sem-ia-de-verdade.js).
function gerar(numeros, opcoes = {}) {
  jest.spyOn(ia, "configurada").mockReturnValue(true);

  return resumo.gerarPendentes({
    apenas: numeros,
    limite: 10,
    pausaMs: 0,
    // Um por vez, para a ordem das chamadas ser previsível; os testes de
    // pedidos ao mesmo tempo passam `simultaneos`.
    simultaneos: 1,
    esperar: async () => {},
    ...opcoes,
  });
}

test("edital novo: gera o resumo e guarda o modelo, a data e o hash", async () => {
  const numero = await criarEdital("novo");
  simularIa(RESPOSTA_VALIDA);

  const contagem = await gerar([numero]);

  expect(contagem).toEqual({ gerados: 1, pulados: 0, comErro: 0 });

  const salvo = await lerResumo(numero);

  expect(salvo.resumo).toEqual({
    ...RESPOSTA_VALIDA,
    valor: 15000.5,
    prazo: expect.any(String),
    onde: "Campinas/SP",
  });
  expect(salvo.resumo_modelo).toBe("modelo-de-teste");
  expect(salvo.resumo_gerado_em).toBeInstanceOf(Date);
  expect(salvo.resumo_hash).toMatch(/^[0-9a-f]{64}$/);
});

test("a IA recebe só os dados públicos do edital", async () => {
  const numero = await criarEdital("publico");
  const chamada = simularIa(RESPOSTA_VALIDA);

  await gerar([numero]);

  const { entrada } = chamada.mock.calls[0][0];

  expect(Object.keys(entrada).sort()).toEqual(
    ["itens", "local", "objeto", "orgao"].sort(),
  );
});

test("mesmo edital sem mudança: não chama a IA de novo", async () => {
  const numero = await criarEdital("sem-mudanca");
  simularIa(RESPOSTA_VALIDA);
  await gerar([numero]);

  // A coleta buscou os itens de novo, mas vieram iguais: o hash é o mesmo.
  await item.substituirDoEdital(numero, [
    {
      numeroItem: 1,
      descricao: "Luva de procedimento M",
      quantidade: 1000,
      unidadeMedida: "Caixa",
    },
  ]);
  await edital.marcarDetalhesColetados(numero);

  jest.restoreAllMocks();
  const chamada = simularIa(RESPOSTA_VALIDA);
  const contagem = await gerar([numero]);

  expect(chamada).not.toHaveBeenCalled();
  expect(contagem).toEqual({ gerados: 0, pulados: 0, comErro: 0 });
});

test("edital com objeto alterado: gera um resumo novo", async () => {
  const numero = await criarEdital("alterado");
  simularIa(RESPOSTA_VALIDA);
  await gerar([numero]);
  const antes = await lerResumo(numero);

  // Como a coleta faz: o PNCP mudou o edital, os itens são buscados de novo.
  await criarEdital("alterado", {
    objetoCompra: "Aquisição de luvas nitrílicas",
    dataAtualizacaoGlobal: "2026-10-01T08:00:00",
  });

  jest.restoreAllMocks();
  const chamada = simularIa({
    o_que_compra: "Luvas nitrílicas.",
    quantidade_principal: null,
  });
  await gerar([numero]);

  const depois = await lerResumo(numero);

  expect(chamada).toHaveBeenCalledTimes(1);
  expect(depois.resumo_hash).not.toBe(antes.resumo_hash);
  expect(depois.resumo.o_que_compra).toBe("Luvas nitrílicas.");
});

test("item alterado também muda o hash", async () => {
  const numero = await criarEdital("item-alterado");
  simularIa(RESPOSTA_VALIDA);
  await gerar([numero]);

  await item.substituirDoEdital(numero, [
    { numeroItem: 1, descricao: "Luva de procedimento G", quantidade: 1000 },
  ]);
  await edital.marcarDetalhesColetados(numero);

  jest.restoreAllMocks();
  const chamada = simularIa(RESPOSTA_VALIDA);
  await gerar([numero]);

  expect(chamada).toHaveBeenCalledTimes(1);
});

test("limite atingido: para e deixa o restante para a próxima execução", async () => {
  const numeros = [
    await criarEdital("limite-1"),
    await criarEdital("limite-2"),
    await criarEdital("limite-3"),
  ];
  simularIa(RESPOSTA_VALIDA);

  const primeira = await gerar(numeros, { limite: 2 });

  expect(primeira).toEqual({ gerados: 2, pulados: 1, comErro: 0 });

  const segunda = await gerar(numeros, { limite: 2 });

  expect(segunda).toEqual({ gerados: 1, pulados: 0, comErro: 0 });
});

test("o de prazo mais próximo vem primeiro", async () => {
  const longe = await criarEdital("prazo-longe", {
    dataEncerramentoProposta: daquiADias(30),
  });
  const perto = await criarEdital("prazo-perto", {
    dataEncerramentoProposta: daquiADias(2),
  });
  simularIa(RESPOSTA_VALIDA);

  await gerar([longe, perto], { limite: 1 });

  expect((await lerResumo(perto)).resumo).not.toBeNull();
  expect((await lerResumo(longe)).resumo).toBeNull();
});

test("edital encerrado ou sem detalhes coletados não ganha resumo", async () => {
  const encerrado = await criarEdital("encerrado", {
    dataEncerramentoProposta: daquiADias(-1),
  });
  const semDetalhes = PREFIXO + "sem-detalhes";

  await edital.salvar({
    numeroControlePNCP: semDetalhes,
    objetoCompra: "Luvas",
    dataEncerramentoProposta: daquiADias(10),
    dataAtualizacaoGlobal: "2026-09-30T10:39:54",
  });
  const chamada = simularIa(RESPOSTA_VALIDA);

  const contagem = await gerar([encerrado, semDetalhes]);

  expect(chamada).not.toHaveBeenCalled();
  expect(contagem).toEqual({ gerados: 0, pulados: 0, comErro: 0 });
});

test("resposta fora do formato: descartada, edital sem resumo, sem tentar de novo até mudar", async () => {
  const numero = await criarEdital("invalida");
  simularIa({ texto: "isto não é o formato" });

  const contagem = await gerar([numero]);

  expect(contagem).toEqual({ gerados: 0, pulados: 0, comErro: 1 });
  expect((await lerResumo(numero)).resumo).toBeNull();

  jest.restoreAllMocks();
  const chamada = simularIa(RESPOSTA_VALIDA);
  await gerar([numero]);

  expect(chamada).not.toHaveBeenCalled();
});

test("resposta recusada: pede de novo com o motivo e guarda a segunda", async () => {
  const numero = await criarEdital("segunda-chance");
  const chamada = simularIa(
    { o_que_compra: "Luvas ".repeat(60), quantidade_principal: null },
    RESPOSTA_VALIDA,
  );

  const contagem = await gerar([numero]);

  expect(contagem).toEqual({ gerados: 1, pulados: 0, comErro: 0 });
  expect(chamada).toHaveBeenCalledTimes(2);

  const segunda = chamada.mock.calls[1][0];

  expect(segunda.instrucoes).toContain("Sua resposta anterior foi recusada");
  expect(segunda.instrucoes).toMatch(/o máximo é 200/);
  expect(segunda.entrada).toEqual(chamada.mock.calls[0][0].entrada);
  expect((await lerResumo(numero)).resumo.o_que_compra).toBe(
    RESPOSTA_VALIDA.o_que_compra,
  );
});

test("recusada duas vezes: descarta sem pedir uma terceira", async () => {
  const numero = await criarEdital("duas-recusas");
  const chamada = simularIa({
    o_que_compra: "Luvas ".repeat(60),
    quantidade_principal: null,
  });

  const contagem = await gerar([numero]);

  expect(chamada).toHaveBeenCalledTimes(2);
  expect(contagem).toEqual({ gerados: 0, pulados: 0, comErro: 1 });
  expect((await lerResumo(numero)).resumo).toBeNull();
});

test("resposta com número inventado é descartada", async () => {
  const numero = await criarEdital("inventada");
  simularIa({
    o_que_compra: "Luvas de procedimento.",
    quantidade_principal: "5000 caixas",
  });

  const contagem = await gerar([numero]);

  expect(contagem.comErro).toBe(1);
  expect((await lerResumo(numero)).resumo).toBeNull();
});

test("429: tenta de novo, com espera crescente", async () => {
  const numero = await criarEdital("limite-ia");
  const chamada = simularIa(
    new ia.ErroLimiteDaIa(null),
    new ia.ErroLimiteDaIa(null),
    RESPOSTA_VALIDA,
  );
  const esperas = [];

  const contagem = await gerar([numero], {
    esperar: async (ms) => esperas.push(ms),
    esperasDe429Ms: [1000, 2000, 4000],
  });

  expect(chamada).toHaveBeenCalledTimes(3);
  expect(esperas).toEqual([1000, 2000]);
  expect(contagem).toEqual({ gerados: 1, pulados: 0, comErro: 0 });
});

test("429 com Retry-After maior: espera o que a API pediu", async () => {
  const numero = await criarEdital("retry-after");
  simularIa(new ia.ErroLimiteDaIa(30), RESPOSTA_VALIDA);
  const esperas = [];

  await gerar([numero], {
    esperar: async (ms) => esperas.push(ms),
    esperasDe429Ms: [1000],
  });

  expect(esperas).toEqual([30_000]);
});

test("429 sem fim: para sem quebrar e deixa para a próxima execução", async () => {
  const numeros = [
    await criarEdital("sempre-429-1"),
    await criarEdital("sempre-429-2"),
  ];
  simularIa(new ia.ErroLimiteDaIa(null));

  const contagem = await gerar(numeros, { esperasDe429Ms: [1, 2] });

  expect(contagem).toEqual({ gerados: 0, pulados: 2, comErro: 0 });
  expect((await lerResumo(numeros[0])).resumo_hash).toBeNull();

  jest.restoreAllMocks();
  simularIa(RESPOSTA_VALIDA);

  expect(await gerar(numeros)).toEqual({ gerados: 2, pulados: 0, comErro: 0 });
});

test("IA fora do ar: para, conta o erro e tenta na próxima execução", async () => {
  const numeros = [await criarEdital("fora-1"), await criarEdital("fora-2")];
  simularIa(new ia.ErroIaIndisponivel("A IA respondeu 503.", 503));

  const contagem = await gerar(numeros);

  expect(contagem).toEqual({ gerados: 0, pulados: 1, comErro: 1 });
  expect((await lerResumo(numeros[0])).resumo_hash).toBeNull();
});

// Simula a IA demorando um pouco, e conta quantos pedidos ficaram em
// andamento ao mesmo tempo. A primeira chamada pode lançar `primeiroErro`.
function simularIaLenta({ primeiroErro } = {}) {
  const medida = { emAndamento: 0, maximo: 0 };
  let chamada = 0;

  const espiao = jest.spyOn(ia, "gerarJson").mockImplementation(async () => {
    const esta = chamada++;

    medida.emAndamento++;
    medida.maximo = Math.max(medida.maximo, medida.emAndamento);
    await new Promise((resolver) => setTimeout(resolver, 30));
    medida.emAndamento--;

    if (esta === 0 && primeiroErro) throw primeiroErro;

    return { dados: RESPOSTA_VALIDA, modelo: "modelo-de-teste" };
  });

  return { espiao, medida };
}

async function criarVarios(nome, quantos) {
  const numeros = [];

  for (let i = 1; i <= quantos; i++) {
    numeros.push(await criarEdital(`${nome}-${i}`));
  }

  return numeros;
}

test("pede vários resumos ao mesmo tempo, no máximo `simultaneos`", async () => {
  const numeros = await criarVarios("paralelo", 5);
  const { medida } = simularIaLenta();

  const contagem = await gerar(numeros, { simultaneos: 3 });

  expect(contagem).toEqual({ gerados: 5, pulados: 0, comErro: 0 });
  expect(medida.maximo).toBe(3);

  for (const numero of numeros) {
    expect((await lerResumo(numero)).resumo).not.toBeNull();
  }
});

test("IA fora do ar com vários ao mesmo tempo: não começa nenhum pedido novo", async () => {
  const numeros = await criarVarios("paralelo-fora", 6);
  const { espiao } = simularIaLenta({
    primeiroErro: new ia.ErroIaIndisponivel("A IA respondeu 503.", 503),
  });

  const contagem = await gerar(numeros, { simultaneos: 2 });

  // Os dois primeiros já estavam em andamento; o que deu certo é guardado.
  expect(espiao).toHaveBeenCalledTimes(2);
  expect(contagem).toEqual({ gerados: 1, pulados: 4, comErro: 1 });
});

test("sem a IA configurada: não faz nada", async () => {
  const numero = await criarEdital("sem-ia");
  const chamada = jest.spyOn(ia, "gerarJson");

  expect(await resumo.gerarPendentes({ apenas: [numero], limite: 10 })).toEqual(
    { gerados: 0, pulados: 0, comErro: 0 },
  );
  expect(chamada).not.toHaveBeenCalled();
});
