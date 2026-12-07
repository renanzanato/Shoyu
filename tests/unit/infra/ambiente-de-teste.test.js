const {
  CABECALHO_BANCO_DE_TESTE,
  ErroAmbienteDeTeste,
  PORTA_DE_DESENVOLVIMENTO,
  aplicarAmbienteDeTeste,
  resolverAmbienteDeTeste,
  validarNomeDoBancoDeTeste,
} = require("../../../infra/ambiente-de-teste.js");
const {
  exigirBancoDeTeste,
  urlDeTeste,
  verificarServidorDeTeste,
} = require("../../ambiente.js");

const ENV_DEV_PADRAO = {
  POSTGRES_HOST: "localhost",
  POSTGRES_PORT: "5432",
  POSTGRES_USER: "shoyu",
  POSTGRES_DB: "shoyu",
  POSTGRES_PASSWORD: "senha-dev",
  DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/shoyu",
  SHOYU_URL: "http://localhost:3000",
  IA_PROVEDOR: "gemini",
  IA_MODELO: "gemini-2.5-pro",
  GEMINI_API_KEY: "chave-gemini-real",
  ANTHROPIC_API_KEY: "chave-anthropic-real",
  TRANSPARENCIA_API_KEY: "chave-transparencia-real",
  INFOSIMPLES_TOKEN: "token-infosimples-real",
  GOOGLE_CLIENT_ID: "google-id-real",
  GOOGLE_CLIENT_SECRET: "google-secret-real",
  WHATSAPP_NUMERO: "5511999999999",
  WHATSAPP_APP_SECRET: "whatsapp-secret-real",
  WHATSAPP_VERIFY_TOKEN: "whatsapp-verify-real",
  WHATSAPP_TOKEN: "whatsapp-token-real",
  WHATSAPP_PHONE_NUMBER_ID: "123456",
};

describe("resolverAmbienteDeTeste", () => {
  test("usa banco shoyu_teste, porta 3001 e distDir próprio por padrão", () => {
    const ambiente = resolverAmbienteDeTeste({
      env: {},
      envDev: ENV_DEV_PADRAO,
    });

    expect(PORTA_DE_DESENVOLVIMENTO).toBe(3000);
    expect(ambiente.bancoDeDesenvolvimento).toBe("shoyu");
    expect(ambiente.bancoDeTeste).toBe("shoyu_teste");
    expect(ambiente.portaDeTeste).toBe(3001);
    expect(ambiente.urlDeTeste).toBe("http://localhost:3001");
    expect(ambiente.distDir).toBe(".next-teste-3001");
    expect(ambiente.databaseUrl).toBe(
      "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste",
    );
    expect(ambiente.env).toEqual({
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: "5432",
      POSTGRES_USER: "shoyu",
      POSTGRES_PASSWORD: "senha-dev",
      POSTGRES_DB: "shoyu_teste",
      DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste",
      PORTA_DE_TESTE: "3001",
      URL_DE_TESTE: "http://localhost:3001",
      PLAYWRIGHT_BASE_URL: "http://localhost:3001",
      NEXT_DIST_DIR: ".next-teste-3001",
      SHOYU_MODO_DE_TESTE: "1",
    });
  });

  test("deriva o banco de teste padrão a partir de envDev customizado", () => {
    const ambiente = resolverAmbienteDeTeste({
      env: {},
      envDev: {
        ...ENV_DEV_PADRAO,
        POSTGRES_DB: "meu_catalogo",
        DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/meu_catalogo",
      },
    });

    expect(ambiente.bancoDeDesenvolvimento).toBe("meu_catalogo");
    expect(ambiente.bancoDeTeste).toBe("meu_catalogo_teste");
    expect(ambiente.databaseUrl).toBe(
      "postgres://shoyu:senha-dev@localhost:5432/meu_catalogo_teste",
    );
  });

  test("aceita sobrescritas de banco, porta, URL base e NEXT_DIST_DIR para execuções paralelas", () => {
    const porDbTeste = resolverAmbienteDeTeste({
      env: {
        POSTGRES_DB_TESTE: "shoyu_teste_lote_2",
        PORTA_DE_TESTE: "3002",
        NEXT_DIST_DIR: ".next-teste-custom",
      },
      envDev: ENV_DEV_PADRAO,
    });

    expect(porDbTeste.bancoDeTeste).toBe("shoyu_teste_lote_2");
    expect(porDbTeste.portaDeTeste).toBe(3002);
    expect(porDbTeste.urlDeTeste).toBe("http://localhost:3002");
    expect(porDbTeste.distDir).toBe(".next-teste-custom");
    expect(porDbTeste.databaseUrl).toBe(
      "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste_lote_2",
    );

    const porPostgresDb = resolverAmbienteDeTeste({
      env: {
        POSTGRES_DB: "shoyu_teste_3",
        PORT: "3003",
        PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3003/",
      },
      envDev: ENV_DEV_PADRAO,
    });

    expect(porPostgresDb.bancoDeTeste).toBe("shoyu_teste_3");
    expect(porPostgresDb.portaDeTeste).toBe(3003);
    expect(porPostgresDb.urlDeTeste).toBe("http://127.0.0.1:3003");
    expect(porPostgresDb.distDir).toBe(".next-teste-3003");

    const porUrlEDatabaseUrl = resolverAmbienteDeTeste({
      env: {
        DATABASE_URL: "postgres://outro:segredo@db:5433/shoyu_teste_4",
        URL_DE_TESTE: "http://localhost:3004/",
      },
      envDev: ENV_DEV_PADRAO,
    });

    expect(porUrlEDatabaseUrl.bancoDeTeste).toBe("shoyu_teste_4");
    expect(porUrlEDatabaseUrl.portaDeTeste).toBe(3004);
    expect(porUrlEDatabaseUrl.urlDeTeste).toBe("http://localhost:3004");
    expect(porUrlEDatabaseUrl.databaseUrl).toBe(
      "postgres://outro:segredo@db:5433/shoyu_teste_4",
    );
    expect(porUrlEDatabaseUrl.env.POSTGRES_HOST).toBe("db");
    expect(porUrlEDatabaseUrl.env.POSTGRES_PORT).toBe("5433");
    expect(porUrlEDatabaseUrl.env.POSTGRES_USER).toBe("outro");
    expect(porUrlEDatabaseUrl.env.POSTGRES_PASSWORD).toBe("segredo");
  });

  test("é idempotente ao rodar novamente sobre o ambiente já aplicado", () => {
    const primeiro = resolverAmbienteDeTeste({
      env: {},
      envDev: ENV_DEV_PADRAO,
    });
    const destino = {};

    aplicarAmbienteDeTeste({ destino, env: {}, envDev: ENV_DEV_PADRAO });

    const segundo = resolverAmbienteDeTeste({
      env: destino,
      envDev: ENV_DEV_PADRAO,
    });

    expect(segundo.bancoDeTeste).toBe(primeiro.bancoDeTeste);
    expect(segundo.portaDeTeste).toBe(primeiro.portaDeTeste);
    expect(segundo.urlDeTeste).toBe(primeiro.urlDeTeste);
    expect(segundo.distDir).toBe(primeiro.distDir);
    expect(segundo.databaseUrl).toBe(primeiro.databaseUrl);
    expect(segundo.env).toEqual(primeiro.env);
  });

  test("urlDeTeste devolve a URL resolvida do ambiente", () => {
    expect(
      urlDeTeste({
        env: { PORTA_DE_TESTE: "3099" },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toBe("http://localhost:3099");
  });

  test("recusa conflito entre POSTGRES_DB e DATABASE_URL sem POSTGRES_DB_TESTE", () => {
    expect(() =>
      resolverAmbienteDeTeste({
        env: {
          POSTGRES_DB: "shoyu_teste_a",
          DATABASE_URL:
            "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste_b",
        },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toThrow(ErroAmbienteDeTeste);
  });

  test("recusa DATABASE_URL apontando para banco de desenvolvimento mesmo com POSTGRES_DB_TESTE", () => {
    expect(() =>
      resolverAmbienteDeTeste({
        env: {
          POSTGRES_DB_TESTE: "shoyu_teste",
          DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/shoyu",
        },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toThrow(
      expect.objectContaining({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      }),
    );
  });

  test("ignora PORT=3000 herdado do shell e recusa conflito entre PORTA_DE_TESTE e URL", () => {
    const semPortaDeDev = resolverAmbienteDeTeste({
      env: { PORT: "3000" },
      envDev: ENV_DEV_PADRAO,
    });
    expect(semPortaDeDev.portaDeTeste).toBe(3001);
    expect(semPortaDeDev.urlDeTeste).toBe("http://localhost:3001");

    expect(() =>
      resolverAmbienteDeTeste({
        env: {
          PORTA_DE_TESTE: "3002",
          URL_DE_TESTE: "http://localhost:3003",
        },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toThrow(ErroAmbienteDeTeste);
  });

  test("recusa porta ou URL inválida", () => {
    for (const portaInvalida of ["0", "65536", "abc", "-1"]) {
      expect(() =>
        resolverAmbienteDeTeste({
          env: { PORTA_DE_TESTE: portaInvalida },
          envDev: ENV_DEV_PADRAO,
        }),
      ).toThrow(ErroAmbienteDeTeste);
    }

    for (const urlInvalida of ["ftp://localhost:3001", "nao-e-url"]) {
      expect(() =>
        resolverAmbienteDeTeste({
          env: { URL_DE_TESTE: urlInvalida },
          envDev: ENV_DEV_PADRAO,
        }),
      ).toThrow(ErroAmbienteDeTeste);
    }
  });

  test("envDoServidor isola chaves pagas e de login de envDev e configura IA falsa", () => {
    const { envDoServidor } = resolverAmbienteDeTeste({
      env: {
        COMPRAS_GOV_CADASTRO_DE_PROPOSTAS:
          "https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/seguro/fornecedor/cadastro-propostas",
      },
      envDev: ENV_DEV_PADRAO,
    });

    expect(envDoServidor.PORT).toBe("3001");
    expect(envDoServidor.SHOYU_URL).toBe("http://localhost:3001");
    expect(envDoServidor.NEXT_DIST_DIR).toBe(".next-teste-3001");
    expect(envDoServidor.SHOYU_MODO_DE_TESTE).toBe("1");
    expect(envDoServidor.POSTGRES_DB).toBe("shoyu_teste");
    expect(envDoServidor.DATABASE_URL).toBe(
      "postgres://shoyu:senha-dev@localhost:5432/shoyu_teste",
    );

    expect(envDoServidor.TRANSPARENCIA_API_KEY).toBe("");
    expect(envDoServidor.INFOSIMPLES_TOKEN).toBe("");
    expect(envDoServidor.GOOGLE_CLIENT_ID).toBe("");
    expect(envDoServidor.GOOGLE_CLIENT_SECRET).toBe("");
    expect(envDoServidor.WHATSAPP_NUMERO).toBe("");
    expect(envDoServidor.WHATSAPP_APP_SECRET).toBe("");
    expect(envDoServidor.WHATSAPP_VERIFY_TOKEN).toBe("");
    expect(envDoServidor.WHATSAPP_TOKEN).toBe("");
    expect(envDoServidor.WHATSAPP_PHONE_NUMBER_ID).toBe("");
    expect(envDoServidor.GEMINI_API_KEY).toBe("");
    // Nenhum navegador nem endereço do Compras.gov.br de verdade (#79).
    for (const nome of [
      "NAVEGADOR_PROVEDOR",
      "BROWSERBASE_API_KEY",
      "BROWSERBASE_PROJECT_ID",
      "COMPRAS_GOV_ENTRADA",
      "COMPRAS_GOV_PARTICIPACOES",
      "COMPRAS_GOV_CADASTRO_DE_PROPOSTAS",
      "GOVBR_SSO_URL",
    ]) {
      expect(envDoServidor[nome]).toBe("");
    }

    expect(envDoServidor.IA_PROVEDOR).toBe("anthropic");
    expect(envDoServidor.IA_MODELO).toBe("modelo-de-teste");
    expect(envDoServidor.ANTHROPIC_API_KEY).toBe("chave-falsa-de-teste");
    expect(envDoServidor.ANTHROPIC_API_KEY).not.toBe(
      ENV_DEV_PADRAO.ANTHROPIC_API_KEY,
    );
  });
});

describe("trava de proteção do banco de desenvolvimento", () => {
  test.each([
    "shoyu",
    "SHOYU",
    "postgres",
    "template0",
    "template1",
    "shoyu_dev",
    "producao",
    "meu_catalogo",
  ])("validarNomeDoBancoDeTeste bloqueia %p", (nome) => {
    expect(() =>
      validarNomeDoBancoDeTeste(nome, {
        envDev: { ...ENV_DEV_PADRAO, POSTGRES_DB: "meu_catalogo" },
      }),
    ).toThrow(
      expect.objectContaining({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      }),
    );
  });

  test("bloqueia até nome com 'teste' se ele for o banco declarado em .env.development", () => {
    expect(() =>
      validarNomeDoBancoDeTeste("meu_banco_teste", {
        envDev: {
          ...ENV_DEV_PADRAO,
          POSTGRES_DB: "meu_banco_teste",
          DATABASE_URL:
            "postgres://shoyu:senha-dev@localhost:5432/meu_banco_teste",
        },
      }),
    ).toThrow(
      expect.objectContaining({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      }),
    );
  });

  test.each([
    "",
    "   ",
    "shoyu teste",
    "shoyu_teste; DROP DATABASE shoyu;",
    "1teste",
    "a".repeat(64),
  ])("rejeita identificador inválido %p", (nome) => {
    expect(() =>
      validarNomeDoBancoDeTeste(nome, { envDev: ENV_DEV_PADRAO }),
    ).toThrow(ErroAmbienteDeTeste);
  });

  test("aceita nomes válidos de banco de teste", () => {
    expect(
      validarNomeDoBancoDeTeste("shoyu_teste", { envDev: ENV_DEV_PADRAO }),
    ).toBe("shoyu_teste");
    expect(
      validarNomeDoBancoDeTeste("shoyu_test_ci_1", { envDev: ENV_DEV_PADRAO }),
    ).toBe("shoyu_test_ci_1");
  });

  test("exigirBancoDeTeste aceita banco de teste sincronizado e bloqueia dev ou divergência", () => {
    expect(
      exigirBancoDeTeste({
        env: {
          POSTGRES_DB: "shoyu_teste",
          DATABASE_URL: "postgres://shoyu:x@localhost:5432/shoyu_teste",
        },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toBe("shoyu_teste");

    expect(() =>
      exigirBancoDeTeste({
        env: { POSTGRES_DB: "shoyu" },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toThrow(
      expect.objectContaining({
        name: "ErroBancoDeDesenvolvimentoProtegido",
      }),
    );

    expect(() =>
      exigirBancoDeTeste({
        env: {
          POSTGRES_DB: "shoyu_teste",
          DATABASE_URL: "postgres://shoyu:x@localhost:5432/shoyu_teste_2",
        },
        envDev: ENV_DEV_PADRAO,
      }),
    ).toThrow(ErroAmbienteDeTeste);
  });
});

describe("verificarServidorDeTeste", () => {
  test("passa quando o servidor responde 200 com o cabeçalho do banco esperado", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ [CABECALHO_BANCO_DE_TESTE]: "shoyu_teste" }),
    });

    await expect(
      verificarServidorDeTeste({
        url: "http://localhost:3001/",
        bancoEsperado: "shoyu_teste",
        fetchImpl,
      }),
    ).resolves.toEqual({
      url: "http://localhost:3001",
      banco: "shoyu_teste",
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "http://localhost:3001/api/v1/status",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  test("falha orientando subir dev:teste quando o servidor não responde ou retorna erro", async () => {
    const offline = jest.fn().mockRejectedValue(new Error("ECONNREFUSED"));

    await expect(
      verificarServidorDeTeste({
        url: "http://localhost:3001",
        bancoEsperado: "shoyu_teste",
        fetchImpl: offline,
      }),
    ).rejects.toThrow(/npm run dev:teste/);

    const status500 = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: new Headers(),
    });

    await expect(
      verificarServidorDeTeste({
        url: "http://localhost:3001",
        bancoEsperado: "shoyu_teste",
        fetchImpl: status500,
      }),
    ).rejects.toThrow(ErroAmbienteDeTeste);
  });

  test("falha quando o servidor responde sem o cabeçalho de teste", async () => {
    const servidorDeDev = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
    });

    await expect(
      verificarServidorDeTeste({
        url: "http://localhost:3000",
        bancoEsperado: "shoyu_teste",
        fetchImpl: servidorDeDev,
      }),
    ).rejects.toThrow(/não está em modo de teste/);
  });

  test("falha quando o servidor usa outro banco", async () => {
    const outroBanco = jest.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ [CABECALHO_BANCO_DE_TESTE]: "shoyu_teste_outro" }),
    });

    await expect(
      verificarServidorDeTeste({
        url: "http://localhost:3001",
        bancoEsperado: "shoyu_teste",
        fetchImpl: outroBanco,
      }),
    ).rejects.toThrow(/diferente do banco de teste esperado/);
  });
});
