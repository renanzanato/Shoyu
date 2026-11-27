const database = require("../../../infra/database.js");
const whatsapp = require("../../../infra/whatsapp.js");
const loginWhatsapp = require("../../../models/login-whatsapp.js");

const CODIGO = /^[BCDFGHJKLMNPQRSTVWXZ23456789]{6}$/;

afterEach(() => {
  jest.restoreAllMocks();
});

function simularInicio() {
  jest.spyOn(database, "query").mockImplementation(async (consulta) => {
    const texto = typeof consulta === "string" ? consulta : consulta.text;

    if (texto.includes("INSERT")) {
      return { rows: [{ expira_em: new Date("2026-11-27T12:00:00Z") }] };
    }

    return { rows: [], rowCount: 0 };
  });

  return jest
    .spyOn(whatsapp, "link")
    .mockImplementation((mensagem) => mensagem);
}

describe("iniciar", () => {
  test("o código tem 6 caracteres, sem vogais nem 0/O e 1/I, e vai na mensagem", async () => {
    const link = simularInicio();

    for (let vez = 0; vez < 30; vez++) {
      const login = await loginWhatsapp.iniciar();

      expect(login.codigo).toMatch(CODIGO);
      expect(link).toHaveBeenCalledWith(
        `Quero entrar no Shoyu. Código: ${login.codigo}`,
      );
    }
  });

  test("cada início sorteia um código diferente", async () => {
    simularInicio();

    const codigos = new Set();

    for (let vez = 0; vez < 50; vez++) {
      codigos.add((await loginWhatsapp.iniciar()).codigo);
    }

    expect(codigos.size).toBe(50);
  });
});

describe("receberMensagens", () => {
  function simularMensagem(texto) {
    jest
      .spyOn(whatsapp, "mensagensDeTexto")
      .mockReturnValue([{ telefone: "5511999999999", texto }]);
    jest.spyOn(whatsapp, "responder").mockResolvedValue();
    jest.spyOn(database, "query").mockResolvedValue({ rows: [], rowCount: 0 });
  }

  test("acha o código na mensagem, mesmo em minúsculas e com espaços", async () => {
    simularMensagem("  bcd234 ");

    await loginWhatsapp.receberMensagens({});

    expect(whatsapp.responder).toHaveBeenCalledWith(
      "5511999999999",
      expect.stringMatching(/não vale mais/),
    );
  });

  test("palavras comuns e texto vazio não são tentativa de login", async () => {
    simularMensagem("Quero entrar no Shoyu, código abaixo");
    await loginWhatsapp.receberMensagens({});

    simularMensagem(undefined);
    await loginWhatsapp.receberMensagens({});

    expect(whatsapp.responder).not.toHaveBeenCalled();
  });
});
