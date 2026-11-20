// Protótipo da trava de completude, sem IA. Para cada leitura concluída:
// G1: um trecho aceito cita outro documento do catálogo que não está na lista.
// G2: o texto do arquivo lido cita um documento central que não está na lista.
const fs = require("fs"),
  path = require("path");
const [A, VAR, ...P] = process.argv.slice(2);
const n = (t) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
const SINAIS = {
  certidao_federal:
    /(fazenda (publica )?federal|receita federal|divida ativa da uniao|tributos federais|fazenda nacional)/,
  certidao_estadual:
    /fazenda (publica )?(estadual|do estado)|(regularidade|certidao).{0,40}estadua/,
  certidao_municipal:
    /fazenda (publica )?municip|(fazenda|regularidade|certidao).{0,60}\bmunicipa/,
  certidao_fgts: /\bfgts\b|fundo de garantia/,
  certidao_trabalhista: /\bcndt\b|debitos trabalhistas|justica do trabalho/,
  certidao_falencia: /falencia|recuperacao judicial/,
  balanco: /balanco patrimonial/,
  atestado_capacidade: /atestados? de capacidade/,
  contrato_social: /contrato social|ato constitutivo|estatuto social/,
  cnpj: /\bcnpj\b|cadastro nacional (de|da) pessoa/,
};
// G2 só olha frases com cara de exigência e descarta as que negam/dispensam.
const CONTEXTO =
  /(apresenta|comprova|prova de|certidao|documenta|habilita|deverao|devera|exigid)/;
const NEGA =
  /(dispensad|nao sera exigid|nao serao exigid|vedad|nao podera participar|nao poderao participar|impedid)/;
const linhas = [];
for (const p of P) {
  const d = path.join(A, p);
  const f = path.join(d, "variantes", `${VAR}.json`);
  if (!fs.existsSync(f)) continue;
  const v = JSON.parse(fs.readFileSync(f));
  if (v.situacao !== "lidas") {
    linhas.push({ p, sit: v.situacao });
    continue;
  }
  const docs = new Set(v.exigencias.map((e) => e.documento));
  const g1 = new Set();
  for (const e of v.exigencias)
    for (const [doc, re] of Object.entries(SINAIS))
      if (!docs.has(doc) && re.test(n(e.trecho))) g1.add(doc);
  const seq = v.exigencias[0]?.seq;
  const g2 = new Set();
  const txt = fs.readFileSync(path.join(d, `${seq}.txt`), "utf8");
  for (const frase of n(txt).split(/(?<=[.;:])\s|\n/)) {
    if (!CONTEXTO.test(frase) || NEGA.test(frase)) continue;
    for (const [doc, re] of Object.entries(SINAIS))
      if (!docs.has(doc) && re.test(frase)) g2.add(doc);
  }
  linhas.push({ p, sit: v.situacao, g1: [...g1], g2: [...g2] });
}
for (const l of linhas)
  console.log(
    l.p,
    VAR,
    l.sit,
    "G1:",
    (l.g1 || []).join(",") || "-",
    "| G2:",
    (l.g2 || []).join(",") || "-",
  );
