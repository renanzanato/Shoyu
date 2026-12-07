const { listarArquivos, prepararMigracao } = require("infra/migracao.js");

const ASSINATURAS = "1796500000000_cria-as-assinaturas";
const PREVIA = "1796600000000_limita-a-previa-da-home";
const RESPOSTA = "1796450000000_responde-ao-pregoeiro";
const APROVACAO = "1796900000000_guarda-a-aprovacao-da-proposta";
const NOVA = "1797000000000_outra";

const ARQUIVOS = [RESPOSTA, ASSINATURAS, PREVIA, APROVACAO];

const ENV_DE_PRODUCAO = {
  GITHUB_ACTIONS: "true",
  GITHUB_REF: "refs/heads/main",
  POSTGRES_HOST: "db.exemplo",
  POSTGRES_USER: "shoyu",
  POSTGRES_PASSWORD: "segredo",
  POSTGRES_DB: "shoyu",
};

function plano(extras) {
  return prepararMigracao({
    producao: true,
    env: ENV_DE_PRODUCAO,
    arquivos: ARQUIVOS,
    ...extras,
  });
}

describe("prepararMigracao em produção", () => {
  test("na main, com tudo já aplicado fora de ordem, não há pendência", () => {
    const resultado = plano({
      aplicadas: [ASSINATURAS, PREVIA, RESPOSTA, APROVACAO],
    });

    expect(resultado.codigo).toBe(0);
    expect(resultado.pendentes).toEqual([]);
    expect(resultado.mensagem).toBe("Nenhuma migration pendente.");
  });

  test("as duas que entraram por branch ainda podem ser aplicadas depois", () => {
    const resultado = plano({
      aplicadas: [RESPOSTA, APROVACAO],
    });

    expect(resultado.pendentes).toEqual([ASSINATURAS, PREVIA]);
  });

  test("migration nova, depois da última, entra", () => {
    const resultado = plano({
      arquivos: [...ARQUIVOS, NOVA],
      aplicadas: [ASSINATURAS, PREVIA, RESPOSTA, APROVACAO],
    });

    expect(resultado.pendentes).toEqual([NOVA]);
  });

  test("migration pendente desconhecida, mais velha que a última, para tudo", () => {
    const desconhecida = "1796550000000_no-meio";
    const resultado = plano({
      arquivos: [...ARQUIVOS, desconhecida].sort(),
      aplicadas: [RESPOSTA, APROVACAO],
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain(desconhecida);
    expect(resultado.mensagem).not.toContain("segredo");
    expect(resultado.pendentes).toBeUndefined();
  });

  test("linha em pgmigrations sem arquivo na main não é apagada: a migration para", () => {
    const resultado = plano({
      arquivos: [RESPOSTA, APROVACAO],
      aplicadas: [ASSINATURAS, APROVACAO],
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain(ASSINATURAS);
    expect(resultado.mensagem).toContain("Não apague");
  });

  test("push fora da main não migra", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        ...ENV_DE_PRODUCAO,
        GITHUB_REF: "refs/heads/pagamento-stripe",
        DATABASE_URL_UNPOOLED:
          "postgres://shoyu:senha-da-branch@db.exemplo/shoyu",
      },
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain("main");
    expect(resultado.url).toBeUndefined();
    expect(resultado.mensagem).not.toContain("senha-da-branch");
  });

  test("preview da Vercel não migra, mesmo sem banco no ambiente", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        VERCEL: "1",
        VERCEL_ENV: "preview",
        VERCEL_GIT_COMMIT_REF: "feat",
      },
    });

    expect(resultado).toEqual({
      codigo: 0,
      mensagem: "Deploy de preview: migrations de produção não rodam.",
    });
  });

  test("deploy de produção fora da main para, sem migrar", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_GIT_COMMIT_REF: "pagamento-stripe",
        DATABASE_URL: "postgres://shoyu:segredo-vercel@db.exemplo/shoyu",
      },
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.url).toBeUndefined();
    expect(resultado.mensagem).not.toContain("segredo-vercel");
  });

  test("produção na main sem banco falha e pede a conexão direta", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_GIT_COMMIT_REF: "main",
      },
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain("DATABASE_URL_UNPOOLED");
    expect(resultado.mensagem).toContain("POSTGRES_HOST");
  });

  test("DATABASE_URL_UNPOOLED vazio não esconde o POSTGRES_*", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: { ...ENV_DE_PRODUCAO, DATABASE_URL_UNPOOLED: "  " },
    });
    const url = new URL(resultado.url);

    expect(url.hostname).toBe("db.exemplo");
    expect(url.pathname).toBe("/shoyu");
    expect(url.password).toBe("segredo");
    expect(url.searchParams.get("sslmode")).toBe("require");
  });

  test("pooler é recusado, e a senha não vai para a mensagem", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        ...ENV_DE_PRODUCAO,
        DATABASE_URL_UNPOOLED:
          "postgres://shoyu:segredo-super@ep-abc-pooler.neon.tech/shoyu",
      },
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain("pooler");
    expect(resultado.mensagem).toContain("ep-abc-pooler.neon.tech");
    expect(resultado.mensagem).not.toContain("segredo-super");
  });

  test("pgbouncer=true também é pooler", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: {
        ...ENV_DE_PRODUCAO,
        DATABASE_URL_UNPOOLED:
          "postgres://shoyu:x@db.exemplo/shoyu?pgbouncer=true",
      },
    });

    expect(resultado.codigo).toBe(1);
    expect(resultado.mensagem).toContain("pooler");
  });

  test("senha com caractere reservado entra escapada na URL", () => {
    const resultado = prepararMigracao({
      producao: true,
      env: { ...ENV_DE_PRODUCAO, POSTGRES_PASSWORD: "p@ss/word" },
    });

    expect(decodeURIComponent(new URL(resultado.url).password)).toBe(
      "p@ss/word",
    );
    expect(resultado.url).not.toContain("p@ss/word");
  });
});

describe("prepararMigracao no desenvolvimento", () => {
  test("usa o DATABASE_URL do .env.development, sem exigir ssl", () => {
    const resultado = prepararMigracao({
      producao: false,
      env: {
        DATABASE_URL: "postgres://shoyu:senha-dev@localhost:5432/shoyu",
        POSTGRES_HOST: "outro-host",
      },
    });
    const url = new URL(resultado.url);

    expect(url.hostname).toBe("localhost");
    expect(url.searchParams.get("sslmode")).toBeNull();
  });

  test("não roda dentro do GitHub Actions nem da Vercel", () => {
    expect(
      prepararMigracao({
        producao: false,
        env: { GITHUB_ACTIONS: "true", DATABASE_URL: "postgres://x" },
      }).codigo,
    ).toBe(1);
    expect(
      prepararMigracao({
        producao: false,
        env: { VERCEL: "1", DATABASE_URL: "postgres://x" },
      }).codigo,
    ).toBe(1);
  });
});

describe("listarArquivos", () => {
  test("enxerga as migrations, inclusive as duas que já estavam em produção", () => {
    const nomes = listarArquivos("infra/migrations");

    expect(nomes).toEqual([...nomes].sort());
    expect(nomes).toEqual(
      expect.arrayContaining([ASSINATURAS, PREVIA, RESPOSTA, APROVACAO]),
    );
  });
});
