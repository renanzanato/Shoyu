const marcacoes = require("../../../models/marcacoes.js");

// O navegador guarda as marcações no localStorage. Aqui um de mentira.
function simularLocalStorage(inicial = {}) {
  const dados = { ...inicial };

  global.localStorage = {
    getItem: (chave) => (chave in dados ? dados[chave] : null),
    setItem: (chave, valor) => {
      dados[chave] = String(valor);
    },
  };

  return dados;
}

afterEach(() => {
  delete global.localStorage;
});

const CNPJ = "12345678000195";

test("guarda e lê as marcações de cada CNPJ", () => {
  const dados = simularLocalStorage();
  const marcados = { balanco: { tem: true, validade: null } };

  marcacoes.guardar(CNPJ, marcados);

  expect(dados[`shoyu:documentos:${CNPJ}`]).toBe(JSON.stringify(marcados));
  expect(marcacoes.ler(CNPJ)).toEqual(marcados);
  expect(marcacoes.ler("outro-cnpj")).toEqual({});
});

test("conteúdo estragado: {}", () => {
  simularLocalStorage({ [`shoyu:documentos:${CNPJ}`]: "{não é json" });

  expect(marcacoes.ler(CNPJ)).toEqual({});
});

test("sem localStorage (servidor, janela anônima bloqueada): {} e não lança", () => {
  expect(marcacoes.ler(CNPJ)).toEqual({});
  expect(() => marcacoes.guardar(CNPJ, {})).not.toThrow();
});

test("localStorage que lança erro: {} e não lança", () => {
  global.localStorage = {
    getItem: () => {
      throw new Error("bloqueado");
    },
    setItem: () => {
      throw new Error("bloqueado");
    },
  };

  expect(marcacoes.ler(CNPJ)).toEqual({});
  expect(() => marcacoes.guardar(CNPJ, {})).not.toThrow();
});
