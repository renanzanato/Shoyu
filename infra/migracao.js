const fs = require("node:fs");

// O que pode ir para o banco de produção, e em que ordem.
//
// Duas migrations já estavam aplicadas em produção antes de existirem na
// main: 179650 (assinaturas, branch do Stripe) e 179660 (prévia da home,
// PR #106). Em 07/12/2026 as da main que faltavam (179645, 179670, 179680,
// 179690) entraram com --no-check-order, então a ordem de `pgmigrations.run_on`
// não bate com o nome do arquivo. O `up` do node-pg-migrate recusa isso
// mesmo sem nada pendente. Aqui a regra é outra: não apaga linha nenhuma;
// recusa migration pendente mais velha que a última já aplicada, exceto
// essas duas, que só criam tabela nova.

const FORA_DE_ORDEM_CONHECIDAS = new Set([
  "1796500000000_cria-as-assinaturas",
  "1796600000000_limita-a-previa-da-home",
]);

const BRANCH_DE_PRODUCAO = "main";

function preenchido(valor) {
  return typeof valor === "string" && valor.trim() !== "";
}

function carimbo(nome) {
  const achado = /^(\d+)_/.exec(nome);

  return achado ? Number(achado[1]) : null;
}

function ehLocal(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function mensagemDeUrlInvalida(origem) {
  return `${origem} não é uma URL de banco.`;
}

// A conexão da migration não pode ser a do pooler: o node-pg-migrate segura
// um advisory lock na sessão, e o pooler em modo transação solta a sessão
// no fim de cada comando.
function conexaoDireta(url, origem) {
  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    return { erro: mensagemDeUrlInvalida(origem) };
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return { erro: mensagemDeUrlInvalida(origem) };
  }

  const host = parsed.hostname;

  if (
    host.includes("pooler") ||
    parsed.searchParams.get("pgbouncer") === "true"
  ) {
    return {
      erro: `${origem} passa pelo pooler (${host}). Use a conexão direta: DATABASE_URL_UNPOOLED, ou POSTGRES_HOST sem pooler.`,
    };
  }

  if (!parsed.searchParams.has("sslmode") && !ehLocal(host)) {
    parsed.searchParams.set("sslmode", "require");
  }

  return { url: parsed.toString() };
}

function urlDosPostgres(env) {
  const host = env.POSTGRES_HOST;
  const usuario = env.POSTGRES_USER;
  const senha = env.POSTGRES_PASSWORD;
  const banco = env.POSTGRES_DB || env.POSTGRES_DATABASE;
  const porta = env.POSTGRES_PORT || "5432";

  if (
    !preenchido(host) ||
    !preenchido(usuario) ||
    !preenchido(senha) ||
    !preenchido(banco)
  ) {
    return null;
  }

  return `postgres://${encodeURIComponent(usuario)}:${encodeURIComponent(senha)}@${host}:${porta}/${banco}`;
}

function escolherUrlDeProducao(env) {
  if (preenchido(env.DATABASE_URL_UNPOOLED)) {
    return conexaoDireta(env.DATABASE_URL_UNPOOLED, "DATABASE_URL_UNPOOLED");
  }

  if (preenchido(env.POSTGRES_URL_NON_POOLING)) {
    return conexaoDireta(
      env.POSTGRES_URL_NON_POOLING,
      "POSTGRES_URL_NON_POOLING",
    );
  }

  const montada = urlDosPostgres(env);

  if (montada) return conexaoDireta(montada, "POSTGRES_*");

  if (preenchido(env.DATABASE_URL)) {
    return conexaoDireta(env.DATABASE_URL, "DATABASE_URL");
  }

  return {
    erro: "Sem conexão direta com o banco. Defina DATABASE_URL_UNPOOLED ou POSTGRES_HOST, POSTGRES_USER, POSTGRES_PASSWORD e POSTGRES_DB.",
  };
}

function escolherUrlDeDesenvolvimento(env) {
  if (preenchido(env.DATABASE_URL)) {
    return conexaoDireta(env.DATABASE_URL, "DATABASE_URL");
  }

  return escolherUrlDeProducao(env);
}

function decisaoDeProducao(env) {
  if (env.GITHUB_ACTIONS === "true") {
    if (env.GITHUB_REF === `refs/heads/${BRANCH_DE_PRODUCAO}`) {
      return { migrar: true };
    }

    return {
      migrar: false,
      erro: `Migrations de produção só rodam na main (ref ${env.GITHUB_REF || "vazia"}).`,
    };
  }

  if (env.VERCEL === "1") {
    if (env.VERCEL_ENV !== "production") {
      return {
        migrar: false,
        motivo: "Deploy de preview: migrations de produção não rodam.",
      };
    }

    if (env.VERCEL_GIT_COMMIT_REF !== BRANCH_DE_PRODUCAO) {
      return {
        migrar: false,
        erro: `Deploy de produção a partir de "${env.VERCEL_GIT_COMMIT_REF || "sem branch"}", não da main. A migration não roda e o deploy para.`,
      };
    }

    return { migrar: true };
  }

  return {
    migrar: false,
    erro: "migrations:producao só roda no GitHub Actions da main ou no build de produção da Vercel.",
  };
}

function decisaoDeDesenvolvimento(env) {
  if (env.GITHUB_ACTIONS === "true" || env.VERCEL === "1") {
    return {
      migrar: false,
      erro: "No CI, migrations usam npm run migrations:producao, e só na main.",
    };
  }

  return { migrar: true };
}

function classificarPendentes(arquivos, aplicadas) {
  const temArquivo = new Set(arquivos);
  const semArquivo = aplicadas.filter((nome) => !temArquivo.has(nome));

  if (semArquivo.length > 0) {
    return {
      erro: `O banco registra migrations que não estão na main: ${semArquivo.join(", ")}. Não apague a linha em pgmigrations: o arquivo precisa estar no repositório.`,
    };
  }

  const jaRodou = new Set(aplicadas);
  const pendentes = arquivos.filter((nome) => !jaRodou.has(nome));
  const maior = aplicadas.reduce((maximo, nome) => {
    const valor = carimbo(nome);

    return valor === null ? maximo : Math.max(maximo, valor);
  }, 0);
  const bloqueadas = pendentes.filter((nome) => {
    const valor = carimbo(nome);

    return (
      valor !== null && valor < maior && !FORA_DE_ORDEM_CONHECIDAS.has(nome)
    );
  });

  if (bloqueadas.length > 0) {
    return {
      erro: `Migrations pendentes anteriores à última já aplicada: ${bloqueadas.join(", ")}. Nada foi aplicado.`,
    };
  }

  return { pendentes };
}

function listarArquivos(diretorio) {
  return fs
    .readdirSync(diretorio)
    .filter((nome) => nome.endsWith(".js"))
    .map((nome) => nome.slice(0, -".js".length))
    .sort();
}

// Sem `arquivos`, só decide se este ambiente pode migrar e devolve a URL.
// Com `arquivos` e `aplicadas`, diz o que falta — ou recusa.
function prepararMigracao({ producao, env, arquivos, aplicadas }) {
  const decisao = producao
    ? decisaoDeProducao(env)
    : decisaoDeDesenvolvimento(env);

  if (decisao.erro) return { codigo: 1, mensagem: decisao.erro };
  if (!decisao.migrar) return { codigo: 0, mensagem: decisao.motivo };

  const banco = producao
    ? escolherUrlDeProducao(env)
    : escolherUrlDeDesenvolvimento(env);

  if (banco.erro) return { codigo: 1, mensagem: banco.erro };
  if (arquivos === undefined) return { url: banco.url };

  const plano = classificarPendentes(arquivos, aplicadas || []);

  if (plano.erro) return { codigo: 1, mensagem: plano.erro, url: banco.url };

  return {
    codigo: 0,
    url: banco.url,
    pendentes: plano.pendentes,
    mensagem:
      plano.pendentes.length === 0
        ? "Nenhuma migration pendente."
        : `Migrations pendentes: ${plano.pendentes.join(", ")}.`,
  };
}

module.exports = {
  listarArquivos,
  prepararMigracao,
};
