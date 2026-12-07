const { execFileSync } = require("node:child_process");
const { Client } = require("pg");
const { listarArquivos, prepararMigracao } = require("../migracao.js");

const DIRETORIO = "infra/migrations";

function hostDaUrl(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function ehLocal(host) {
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

// A mesma leitura que o node-pg-migrate faz (run_on, id), para saber o que
// já entrou sem pedir o check-order dele.
async function lerAplicadas(databaseUrl) {
  const cliente = new Client({
    connectionString: databaseUrl,
    ssl: ehLocal(hostDaUrl(databaseUrl))
      ? undefined
      : { rejectUnauthorized: false },
  });

  await cliente.connect();

  try {
    const resultado = await cliente.query(
      "SELECT name FROM pgmigrations ORDER BY run_on, id;",
    );

    return resultado.rows.map((linha) => linha.name);
  } catch (erro) {
    if (erro.code === "42P01") return [];
    throw erro;
  } finally {
    await cliente.end();
  }
}

function aplicar(databaseUrl, producao) {
  const binario = require.resolve("node-pg-migrate/bin/node-pg-migrate");
  const argumentos = [binario, "-m", DIRETORIO, "up", "--no-check-order"];

  if (producao) argumentos.push("--advisory-lock-mode=wait");

  execFileSync(process.execPath, argumentos, {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}

function imprimir(resultado) {
  const escrever = resultado.codigo === 0 ? console.log : console.error;

  escrever(resultado.mensagem);
}

async function principal(argv = process.argv.slice(2), env = process.env) {
  const producao = argv.includes("--producao");
  const aberto = prepararMigracao({ producao, env });

  if (!aberto.url) {
    imprimir(aberto);
    return aberto.codigo;
  }

  let aplicadas;

  try {
    aplicadas = await lerAplicadas(aberto.url);
  } catch (erro) {
    console.error("Não deu para ler a tabela pgmigrations.");
    console.error(erro.message);
    return 1;
  }

  const plano = prepararMigracao({
    producao,
    env,
    arquivos: listarArquivos(DIRETORIO),
    aplicadas,
  });

  imprimir(plano);

  if (plano.codigo !== 0 || plano.pendentes.length === 0) return plano.codigo;

  try {
    aplicar(plano.url, producao);
  } catch {
    console.error("A migration falhou.");
    return 1;
  }

  return 0;
}

module.exports = {
  principal,
};

if (require.main === module) {
  principal()
    .then((codigo) => process.exit(codigo))
    .catch((erro) => {
      console.error(erro.message);
      process.exit(1);
    });
}
