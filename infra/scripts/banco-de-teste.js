const {
  garantirBancoDeTeste,
  limparBancoDeTeste,
  migrarBancoDeTeste,
} = require("../banco-de-teste.js");

const SUBCOMANDOS = {
  async preparar() {
    const { banco } = await garantirBancoDeTeste();
    console.log(`Banco de teste pronto: ${banco}`);
  },
  async migrar() {
    const { saida } = await migrarBancoDeTeste();
    if (saida) process.stdout.write(saida);
  },
  async limpar() {
    const { banco } = await limparBancoDeTeste();
    console.log(`Banco de teste limpo: ${banco}`);
  },
};

async function main() {
  const [subcomando] = process.argv.slice(2);
  const acao = SUBCOMANDOS[subcomando];

  if (!acao) {
    console.error(
      "Uso: node infra/scripts/banco-de-teste.js <preparar|migrar|limpar>",
    );
    process.exit(1);
  }

  await acao();
}

main().catch((erro) => {
  console.error(erro.message);
  process.exit(1);
});
