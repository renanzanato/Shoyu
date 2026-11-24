// Ferramenta de medição (não é código da aplicação): resume o registro de
// uma amostra do feed (amostra-do-feed.mjs + comparar-amostra.mjs) no que a
// issue #6 pede publicar: tamanho, cobertura da verificação e a proporção
// de falsos abertos, por estrato, com as lacunas.
//
// Todos os editais da amostra estavam no feed (o Shoyu os recomendava).
// - verificado na origem: a página da plataforma foi lida e deu a fase;
// - só PNCP: a origem não foi lida (sem link, captcha, Cloudflare, erro) e
//   a fase observada vem do PNCP ao vivo;
// - não confirmada: nem a origem nem o PNCP dão a fase com segurança;
// - falso aberto: a fase observada (origem ou PNCP ao vivo) é encerrada ou
//   suspensa, e o Shoyu o mostrava como aberto.
//
// Uso:
//   node docs/qualidade-do-feed/resumir-amostra.mjs <amostra.json> <registro.json>
import fs from "node:fs";

const [, , arquivoDaAmostra, arquivoDoRegistro] = process.argv;
const amostra = JSON.parse(fs.readFileSync(arquivoDaAmostra, "utf8"));
const registros = JSON.parse(fs.readFileSync(arquivoDoRegistro, "utf8"));
const registroPorNumero = new Map(
  registros.map((r) => [r.numero_controle_pncp, r]),
);

const FASES_DA_ORIGEM = ["aberta", "encerrada", "suspensa"];
const NAO_ABERTA = ["encerrada", "suspensa"];

function classificar(r) {
  const origemLida =
    r.origem?.resultado === "lida" && FASES_DA_ORIGEM.includes(r.origem?.fase);
  const observada = r.fase_observada?.fase;

  return {
    cobertura: origemLida
      ? "origem"
      : observada === "nao_confirmada"
        ? "nao_confirmada"
        : "so_pncp",
    falsoAberto: NAO_ABERTA.includes(observada),
    lacuna: origemLida ? null : (r.origem?.resultado ?? "sem_link"),
  };
}

const porEstrato = new Map();
const lacunas = new Map();
const falsos = [];
let total = 0;

for (const sorteado of amostra) {
  const r = registroPorNumero.get(sorteado.numero_controle_pncp);

  if (!r) continue;

  total++;

  const c = classificar(r);
  const linha = porEstrato.get(sorteado.estrato) ?? {
    n: 0,
    origem: 0,
    so_pncp: 0,
    nao_confirmada: 0,
    falsos_abertos: 0,
  };

  linha.n++;
  linha[c.cobertura]++;

  if (c.falsoAberto) {
    linha.falsos_abertos++;
    falsos.push({
      numero: r.numero_controle_pncp,
      estrato: sorteado.estrato,
      fase: r.fase_observada,
      origem: r.urls?.origem,
    });
  }

  if (c.lacuna) lacunas.set(c.lacuna, (lacunas.get(c.lacuna) ?? 0) + 1);

  porEstrato.set(sorteado.estrato, linha);
}

const soma = (campo) =>
  [...porEstrato.values()].reduce((s, linha) => s + linha[campo], 0);
const pct = (n, d) =>
  d ? `${((100 * n) / d).toFixed(1).replace(".", ",")}%` : "—";

console.log(`Tamanho da amostra: ${total} (de ${amostra.length} sorteados)`);
console.log(
  `Verificados na origem: ${soma("origem")} (${pct(soma("origem"), total)}); só PNCP: ${soma("so_pncp")}; não confirmados: ${soma("nao_confirmada")}`,
);
console.log(
  `Falsos abertos: ${falsos.length}/${total} (${pct(falsos.length, total)})`,
);
console.log(
  "\n| Estrato | n | Origem | Só PNCP | Não confirmada | Falsos abertos |",
);
console.log("| --- | --- | --- | --- | --- | --- |");

for (const [estrato, l] of [...porEstrato].sort()) {
  console.log(
    `| ${estrato} | ${l.n} | ${l.origem} | ${l.so_pncp} | ${l.nao_confirmada} | ${l.falsos_abertos} |`,
  );
}

console.log("\nLacunas (origem não lida):");
for (const [motivo, n] of [...lacunas].sort((a, b) => b[1] - a[1])) {
  console.log(`- ${motivo}: ${n}`);
}

if (falsos.length) {
  console.log("\nFalsos abertos:");
  for (const f of falsos) console.log(`- ${JSON.stringify(f)}`);
}
