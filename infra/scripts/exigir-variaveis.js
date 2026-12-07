// Falha se alguma variável nomeada em EXIGIR (separadas por vírgula) vier
// vazia. O workflow da sessão pública usa isto para não ficar verde sem
// banco, cofre ou página do Compras.gov.br.

if (!process.env.EXIGIR) {
  console.error("EXIGIR não lista nenhuma variável.");
  process.exit(1);
}

const faltando = process.env.EXIGIR.split(",")
  .map((nome) => nome.trim())
  .filter(Boolean)
  .filter((nome) => !process.env[nome] || !String(process.env[nome]).trim());

if (faltando.length > 0) {
  console.error(`Faltam variáveis: ${faltando.join(", ")}.`);
  process.exit(1);
}
