const { execFileSync, spawn } = require("node:child_process");
const {
  PORTA_DE_DESENVOLVIMENTO,
  resolverAmbienteDeTeste,
} = require("../ambiente-de-teste.js");
const { migrarBancoDeTeste } = require("../banco-de-teste.js");

function listarPidsNaPorta(porta) {
  try {
    const saida = execFileSync("lsof", ["-ti", `:${porta}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return saida
      .split(/\s+/)
      .map((linha) => linha.trim())
      .filter((linha) => /^\d+$/.test(linha))
      .map(Number);
  } catch {
    return [];
  }
}

function recusarPortaDeDesenvolvimento(porta, acao) {
  if (porta === PORTA_DE_DESENVOLVIMENTO) {
    console.error(
      `Recusando ${acao} na porta ${PORTA_DE_DESENVOLVIMENTO}: ela pertence ao servidor de desenvolvimento (use uma porta separada, padrão 3001).`,
    );
    process.exit(1);
  }
}

function pararServidorDeTeste() {
  const ambiente = resolverAmbienteDeTeste();
  recusarPortaDeDesenvolvimento(ambiente.portaDeTeste, "parar servidor");

  for (const pid of listarPidsNaPorta(ambiente.portaDeTeste)) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Processo já encerrado.
    }
  }
}

async function iniciarServidorDeTeste() {
  const ambiente = resolverAmbienteDeTeste();
  recusarPortaDeDesenvolvimento(
    ambiente.portaDeTeste,
    "subir servidor de teste",
  );
  await migrarBancoDeTeste();

  console.log(
    `[dev:teste] banco=${ambiente.bancoDeTeste} porta=${ambiente.portaDeTeste} distDir=${ambiente.distDir}`,
  );

  const nextBin = require.resolve("next/dist/bin/next");
  const filho = spawn(
    process.execPath,
    [nextBin, "dev", "-p", String(ambiente.portaDeTeste)],
    {
      stdio: "inherit",
      env: ambiente.envDoServidor,
    },
  );

  let encerrando = false;
  for (const sinal of ["SIGINT", "SIGTERM"]) {
    process.on(sinal, () => {
      encerrando = true;
      if (!filho.killed) filho.kill(sinal);
    });
  }

  filho.on("error", (erro) => {
    console.error(erro.message);
    process.exit(1);
  });

  filho.on("exit", (codigo, sinal) => {
    if (codigo !== null) process.exit(codigo);
    process.exit(encerrando ? 0 : sinal ? 1 : 0);
  });
}

async function main() {
  if (process.argv.includes("--parar")) {
    pararServidorDeTeste();
    return;
  }

  await iniciarServidorDeTeste();
}

main().catch((erro) => {
  console.error(erro.message);
  process.exit(1);
});
