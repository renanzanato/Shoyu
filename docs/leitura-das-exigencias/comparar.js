// Compara a saída de cada variante com a referência de cada edital.
// Uso: node comparar.js <amostra> <prefixos...>
// Casamento: um item da variante casa com um da referência se os trechos se
// sobrepõem (40 caracteres compactos em comum) ou, se não, mesmo documento e
// mesmo arquivo/página (±1). Cada item da referência casa com no máximo um
// grupo de itens; o resto vira omissão (referência) ou não casado (variante).
const fs = require("node:fs");
const path = require("node:path");
const [AMOSTRA, ...PREFIXOS] = process.argv.slice(2);

const c = (t) =>
  (t || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
function sobrepoe(a, b, n = 40) {
  a = c(a);
  b = c(b);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const [curto, longo] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i + n <= curto.length; i += 10)
    if (longo.includes(curto.slice(i, i + n))) return true;
  return false;
}

function casar(ref, itens) {
  const casados = new Map(); // ref.id -> [itens]
  const sobras = [];
  for (const it of itens) {
    let alvo =
      ref.exigencias.find(
        (r) =>
          r.fontes.some((f) => sobrepoe(f.trecho, it.trecho)) &&
          r.documento === it.documento,
      ) ||
      ref.exigencias.find((r) =>
        r.fontes.some((f) => sobrepoe(f.trecho, it.trecho)),
      ) ||
      ref.exigencias.find(
        (r) =>
          r.documento === it.documento &&
          r.documento !== "outro" &&
          r.documento !== "declaracoes" &&
          r.fontes.some(
            (f) => f.seq === it.seq && Math.abs(f.pagina - it.pagina) <= 1,
          ),
      );
    if (alvo) {
      if (!casados.has(alvo.id)) casados.set(alvo.id, []);
      casados.get(alvo.id).push(it);
    } else sobras.push(it);
  }
  return { casados, sobras };
}

const linhas = [];
for (const p of PREFIXOS) {
  const dir = path.join(AMOSTRA, p);
  const refF = path.join(dir, "referencia.json");
  if (!fs.existsSync(refF)) {
    console.log(p, "sem referência");
    continue;
  }
  const ref = JSON.parse(fs.readFileSync(refF));
  const obrig = ref.exigencias.filter(
    (r) => r.obrigatoria && r.fase !== "execucao",
  );
  const vdir = path.join(dir, "variantes");
  const arquivos = fs.existsSync(vdir)
    ? fs
        .readdirSync(vdir)
        .filter((f) => f.endsWith(".json"))
        .sort()
    : [];
  const atual = JSON.parse(
    fs.readFileSync(path.join(dir, "shoyu-atual.json")),
  ) || { situacao: "nao_lido", exigencias: [] };
  const fontes = [
    [
      "gravado",
      {
        situacao: atual.situacao,
        exigencias: (atual.exigencias || []).map((e) => ({
          ...e,
          seq: (
            JSON.parse(
              fs.readFileSync(path.join(dir, "indice.json")),
            ).arquivos.find((a) => a.url === atual.arquivo?.url) || {}
          ).seq,
        })),
      },
    ],
  ];
  for (const f of arquivos)
    fontes.push([
      f.replace(".json", ""),
      JSON.parse(fs.readFileSync(path.join(vdir, f))),
    ]);
  for (const [nome, v] of fontes) {
    const { casados, sobras } = casar(ref, v.exigencias || []);
    const omitidas = obrig.filter((r) => !casados.has(r.id));
    const foraDeFase = [...casados.keys()]
      .map((id) => ref.exigencias.find((r) => r.id === id))
      .filter(
        (r) => r.fase !== "envio_inicial" || r.condicao || !r.obrigatoria,
      );
    linhas.push({
      edital: p,
      variante: nome,
      situacao: v.situacao,
      itens: (v.exigencias || []).length,
      ref_obrig: obrig.length,
      omitidas: omitidas.length,
      sem_casar: sobras.length,
      casadas_com_condicao: foraDeFase.length,
      omitidas_ids: omitidas.map((r) => `${r.id}:${r.documento}`).join(" "),
      sobras: sobras.map(
        (s) =>
          `${s.documento}@${s.seq}p${s.pagina}: ${s.descricao.slice(0, 60)}`,
      ),
    });
  }
}
fs.writeFileSync(
  path.join(AMOSTRA, "..", "comparacao.json"),
  JSON.stringify(linhas, null, 1),
);
console.log("edital   variante situacao        itens ref omit semcasar cond");
for (const l of linhas)
  console.log(
    [
      l.edital,
      l.variante.padEnd(8),
      (l.situacao || "").padEnd(15),
      String(l.itens).padStart(4),
      String(l.ref_obrig).padStart(3),
      String(l.omitidas).padStart(4),
      String(l.sem_casar).padStart(8),
      String(l.casadas_com_condicao).padStart(4),
    ].join(" "),
  );
