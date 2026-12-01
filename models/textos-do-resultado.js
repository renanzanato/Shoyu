// Como o resultado de um edital do Funil se escreve, no cartão, no aviso do
// painel e no e-mail. Puro: vai para o navegador (models/painel.js) e para o
// servidor (models/avisos.js), sem a regra se repetir.

const NOMES_DOS_RESULTADOS = { ganhou: "Ganhou", perdeu: "Perdeu" };

// { titulo, detalhe } do aviso de resultado. `movido`: o Shoyu levou o
// edital para Resultado; senão, a pessoa já o tinha posto lá.
function textoDoResultado({ resultado, movido }) {
  return {
    titulo: `A sua empresa ${resultado === "ganhou" ? "ganhou" : "perdeu"}`,
    detalhe: movido
      ? "Saiu no PNCP. O Shoyu moveu o edital para Resultado no seu Funil."
      : "Saiu no PNCP. O edital já estava em Resultado no seu Funil e agora tem a marcação e a fonte.",
  };
}

exports.NOMES_DOS_RESULTADOS = NOMES_DOS_RESULTADOS;
exports.textoDoResultado = textoDoResultado;
