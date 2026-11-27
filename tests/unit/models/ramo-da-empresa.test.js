const ramo = require("../../../models/ramo.js");
const { empresaDaReceita } = require("../../empresa-da-receita.js");

// Respostas reais da BrasilAPI (ver docs/fonte-de-cnpj.md).
const jsonAtiva = require("../../fixtures/brasilapi/ativa-26546841000192.json");
const jsonBaixada = require("../../fixtures/brasilapi/baixada-67112284000189.json");
const jsonMei = require("../../fixtures/brasilapi/mei-27960132000111.json");

let ativa;
let baixada;
let mei;

beforeAll(async () => {
  ativa = await empresaDaReceita(jsonAtiva);
  baixada = await empresaDaReceita(jsonBaixada);
  mei = await empresaDaReceita(jsonMei);
});

const MAPA = require("../../../config/cnaes.json");

function empresaCom(cnaePrincipalCodigo, secundarios = []) {
  return {
    cnaePrincipalCodigo,
    cnaesSecundarios: secundarios.map((codigo) => ({
      codigo,
      descricao: "...",
    })),
  };
}

describe("mapa de CNAEs em config/cnaes.json", () => {
  test("toda linha tem um prefixo de CNAE, a descrição e os ramos", () => {
    for (const linha of MAPA) {
      expect(linha).toEqual({
        cnae: expect.stringMatching(/^\d{2,7}$/),
        descricao: expect.any(String),
        ramos: expect.any(Array),
      });
      expect(linha.descricao.trim()).not.toBe("");
    }
  });

  test("nenhum prefixo aparece duas vezes", () => {
    const prefixos = MAPA.map((linha) => linha.cnae);

    expect(new Set(prefixos).size).toBe(prefixos.length);
  });

  test("todo ramo citado existe em config/ramos.json", () => {
    const ids = ramo.listar().map((item) => item.id);

    for (const linha of MAPA) {
      for (const id of linha.ramos) {
        expect(ids).toContain(id);
      }
    }
  });

  test("todo ramo tem pelo menos um CNAE", () => {
    const comCnae = new Set(MAPA.flatMap((linha) => linha.ramos));

    for (const item of ramo.listar()) {
      expect(comCnae).toContain(item.id);
    }
  });
});

describe("classificarEmpresa", () => {
  test.each([
    ["4773100", ["saude"]], // comércio varejista de artigos médicos e ortopédicos
    ["4645101", ["saude"]], // atacado de instrumentos médico-cirúrgicos
    ["3292202", ["epi"]], // fabricação de equipamentos de segurança pessoal
    ["6201501", ["ti"]], // desenvolvimento de software sob encomenda
    ["8122200", ["limpeza"]], // imunização e controle de pragas
    ["5620101", ["alimentacao"]], // alimentos preparados para empresas
    ["4744099", ["obras"]], // materiais de construção em geral
    ["4520001", ["veiculos"]], // manutenção mecânica de veículos
    ["4647801", ["escritorio"]], // atacado de artigos de escritório
    ["8011101", ["servicos_gerais"]], // vigilância e segurança privada
  ])("CNAE %p aponta para %p", (codigo, ramos) => {
    expect(ramo.classificarEmpresa(empresaCom(codigo)).ramos).toEqual(ramos);
  });

  test("um CNAE pode apontar para mais de um ramo", () => {
    // Recarga de cartuchos para impressoras.
    expect(ramo.classificarEmpresa(empresaCom("4751202")).ramos).toEqual([
      "ti",
      "escritorio",
    ]);
  });

  test("vale o prefixo mais longo: farmácia é saúde, a veterinária não", () => {
    expect(ramo.classificarEmpresa(empresaCom("4771701")).ramos).toEqual([
      "saude",
    ]);
    expect(ramo.classificarEmpresa(empresaCom("4771704")).ramos).toEqual([]);
  });

  test("considera o CNAE principal e os secundários", () => {
    // Principal: telefonia (ti). Secundários: informática (ti), lanchonete
    // (alimentação) e dois que não estão no mapa.
    expect(ramo.classificarEmpresa(ativa)).toEqual({
      ramos: ["ti", "alimentacao"],
      cnaesSemRamo: ["4757100", "9521500"],
      perguntarOQueVende: false,
    });
  });

  test("um secundário basta quando o principal não está no mapa", () => {
    // Cabeleireiro (fora do mapa) que também vende artigos médicos.
    const empresa = empresaCom("9602501", ["4773100"]);

    expect(ramo.classificarEmpresa(empresa)).toEqual({
      ramos: ["saude"],
      cnaesSemRamo: ["9602501"],
      perguntarOQueVende: false,
    });
  });

  test("ramos sem repetição, na ordem de config/ramos.json", () => {
    const empresa = empresaCom("8011101", ["4744099", "4773100", "4329104"]);

    expect(ramo.classificarEmpresa(empresa).ramos).toEqual([
      "saude",
      "obras",
      "servicos_gerais",
    ]);
  });

  test("empresas reais de obras", () => {
    expect(ramo.classificarEmpresa(baixada).ramos).toEqual(["obras"]);
    expect(ramo.classificarEmpresa(mei).ramos).toEqual(["obras"]);
  });
});

describe("CNAE sem mapeamento", () => {
  test("não quebra: a empresa fica sem ramo e o Shoyu pergunta o que ela vende", () => {
    // Cabeleireiros.
    expect(ramo.classificarEmpresa(empresaCom("9602501"))).toEqual({
      ramos: [],
      cnaesSemRamo: ["9602501"],
      perguntarOQueVende: true,
    });
  });

  test("CNAE marcado no mapa como sem ramo também faz perguntar", () => {
    // Tabacaria: está no mapa, de propósito sem ramo. Não entra em
    // cnaesSemRamo, que lista só o que falta mapear.
    expect(ramo.classificarEmpresa(empresaCom("4729601"))).toEqual({
      ramos: [],
      cnaesSemRamo: [],
      perguntarOQueVende: true,
    });
  });

  test("empresa sem CNAE informado faz perguntar", () => {
    expect(ramo.classificarEmpresa(empresaCom(null))).toEqual({
      ramos: [],
      cnaesSemRamo: [],
      perguntarOQueVende: true,
    });
  });

  test("empresa sem a lista de secundários não quebra", () => {
    expect(
      ramo.classificarEmpresa({ cnaePrincipalCodigo: "4773100" }).ramos,
    ).toEqual(["saude"]);
  });
});
