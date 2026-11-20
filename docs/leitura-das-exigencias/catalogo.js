// Métrica no nível do catálogo (o que o card conta): documentos do catálogo
// exigidos sem condição pela referência e ausentes da saída (omitidos), e
// documentos na saída que a referência não exige de todos (indevidos: só
// condicionais, só não-exigência ou inexistentes). "outro" fica de fora.
const fs = require("fs"),
  path = require("path");
const [A, ...P] = process.argv.slice(2);
const rows = [];
for (const p of P) {
  const d = path.join(A, p),
    ref = JSON.parse(fs.readFileSync(path.join(d, "referencia.json")));
  const inc = new Set(
    ref.exigencias
      .filter(
        (r) =>
          r.obrigatoria &&
          !r.condicao &&
          r.fase !== "execucao" &&
          r.documento !== "outro",
      )
      .map((r) => r.documento),
  );
  const qualquer = new Set(ref.exigencias.map((r) => r.documento));
  const envio = new Set(
    ref.exigencias
      .filter((r) => r.obrigatoria && !r.condicao && r.fase === "envio_inicial")
      .map((r) => r.documento),
  );
  const fontes = [
    [
      "gravado",
      JSON.parse(fs.readFileSync(path.join(d, "shoyu-atual.json"))) || {
        situacao: "nao_lido",
        exigencias: [],
      },
    ],
  ];
  for (const f of fs.readdirSync(path.join(d, "variantes")).sort())
    fontes.push([
      f.replace(".json", ""),
      JSON.parse(fs.readFileSync(path.join(d, "variantes", f))),
    ]);
  for (const [n, v] of fontes) {
    const out = new Set(
      (v.exigencias || []).map((e) => e.documento).filter((x) => x !== "outro"),
    );
    const omit = [...inc].filter((x) => !out.has(x));
    const indev = [...out].filter((x) => !qualquer.has(x));
    const soCond = [...out].filter((x) => qualquer.has(x) && !inc.has(x));
    const foraEnvio = [...out].filter((x) => inc.has(x) && !envio.has(x));
    rows.push({
      p,
      n,
      sit: v.situacao,
      out: out.size,
      inc: inc.size,
      omit,
      indev,
      soCond,
      foraEnvio,
    });
  }
}
fs.writeFileSync(
  path.join(A, "..", "catalogo.json"),
  JSON.stringify(rows, null, 1),
);
console.log(
  "edital   var      sit       docs ref omit indev cond convoc | omitidos",
);
for (const r of rows)
  console.log(
    r.p,
    r.n.padEnd(8),
    (r.sit || "").slice(0, 9).padEnd(9),
    String(r.out).padStart(4),
    String(r.inc).padStart(3),
    String(r.omit.length).padStart(4),
    String(r.indev.length).padStart(5),
    String(r.soCond.length).padStart(4),
    String(r.foraEnvio.length).padStart(6),
    "|",
    r.omit.join(","),
    r.indev.length ? " INDEV:" + r.indev.join(",") : "",
  );
