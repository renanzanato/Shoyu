// Roda variantes da leitura de exigências sobre os textos já extraídos da
// amostra, sem tocar no banco. Uso: node experimento.js <amostra> <variante> <run> <prefixos...>
// Variantes:
//  A  fluxo atual: candidatos (tipos 2,1,4; mais recente), até 3, o primeiro com exigências vence
//  B  A + revisão que procura exigências ausentes no mesmo arquivo
//  C  o arquivo de A lido por seções de até 12 páginas
//  D  A sobre todos os arquivos que parecem vigentes (regra por tipo e título), união
const fs = require("node:fs");
const path = require("node:path");
process.chdir("/workspaces/Shoyu");
const ex = require("/workspaces/Shoyu/models/exigencias.js");
const ia = require("/workspaces/Shoyu/infra/ia.js");
const { prioridadeDoNome } = require("/workspaces/Shoyu/infra/documento.js");

const [AMOSTRA, VARIANTE, RUN, ...PREFIXOS] = process.argv.slice(2);
const TEMPO = 180_000;

const ESQUEMA = {
  type: "object",
  properties: {
    traz_exigencias: { type: "boolean" },
    exigencias: {
      type: "array",
      items: {
        type: "object",
        properties: {
          categoria: { type: "string", enum: Object.keys(ex.CATEGORIAS) },
          documento: { type: "string" },
          descricao: { type: "string" },
          trecho: { type: "string" },
        },
        required: ["categoria", "documento", "descricao", "trecho"],
        additionalProperties: false,
      },
    },
  },
  required: ["traz_exigencias", "exigencias"],
  additionalProperties: false,
};

function paginasDe(dir, seq) {
  const f = path.join(dir, `${seq}.txt`);
  if (!fs.existsSync(f)) return null;
  return fs
    .readFileSync(f, "utf8")
    .split(/^=== PÁGINA \d+ ===\n?/m)
    .slice(1)
    .map((p) => p.replace(/\n$/, ""));
}

async function pedir(paginas, instrucoes, offset = 0) {
  const r = await ia.gerarJson({
    instrucoes,
    entrada: {
      paginas: paginas.map((texto, i) => ({ pagina: i + 1 + offset, texto })),
    },
    esquema: ESQUEMA,
    tempoMaximoMs: TEMPO,
  });
  return r.dados;
}

// O lerComIa de main hoje, com registro do que aconteceu.
async function lerComoHoje(paginasCruas, log) {
  const paginas = ex.semPlanilhas(paginasCruas);
  let dados = await pedir(paginas, ex.INSTRUCOES);
  log.brutas1 = dados?.exigencias?.length ?? null;
  let v = ex.validarResposta(dados, paginas);
  log.recusadas1 = v?.recusadas.length ?? null;
  if (v === null || v.recusadas.length > 0) {
    const motivos =
      v === null
        ? "A resposta não veio no formato pedido."
        : v.recusadas.slice(0, 5).join(" ");
    dados = await pedir(
      paginas,
      `${ex.INSTRUCOES}\n\nSua resposta anterior foi recusada: ${motivos} Responda de novo seguindo as regras.`,
    );
    log.brutas2 = dados?.exigencias?.length ?? null;
    const s = ex.validarResposta(dados, paginas);
    log.recusadas2 = s?.recusadas.length ?? null;
    if (s !== null) v = s;
  }
  return v;
}

function candidatos(indice) {
  const ordem = [2, 1, 4];
  return indice.arquivos
    .filter((a) => ordem.includes(a.tipo))
    .sort(
      (a, b) =>
        ordem.indexOf(a.tipo) - ordem.indexOf(b.tipo) ||
        (VARIANTE.startsWith("N")
          ? prioridadeDoNome(a.titulo || "") - prioridadeDoNome(b.titulo || "")
          : 0) ||
        String(b.data_publicacao_pncp).localeCompare(
          String(a.data_publicacao_pncp),
        ) ||
        b.seq - a.seq,
    )
    .slice(0, 3);
}

const NAO_FONTE =
  /minuta|contrato|resultado|\bata\b|portaria|parecer|nota de bloqueio|autoriza|homolog|adjudic|estudo t[eé]cnico|\betp\b|dfd|formaliza[cç][aã]o de demanda|mapa de risco|suspens/i;
function vigentes(indice) {
  return indice.arquivos.filter((a) => {
    if (a.erro || !a.paginas) return false;
    const t = (a.titulo || "") + (a.no_zip ? ` ${a.no_zip}` : "");
    if ([2, 1, 4, 6].includes(a.tipo))
      return !/minuta|contrato/i.test(t) || /retific/i.test(t);
    if (a.tipo === 16)
      return !NAO_FONTE.test(t) || /retific|errata|adendo/i.test(t);
    return false;
  });
}

const REVISAO = `${"Você revisa a leitura de um edital de licitação."}
Recebe o texto do documento, página por página, e a lista de exigências já encontradas.
Procure no documento exigências de habilitação, credenciamento ou proposta que a empresa precisa apresentar ou cumprir e que NÃO estão na lista: certidões, atestados, registros, balanço e índices, declarações, amostras, garantias, visita técnica.
Uma frase que pede dois documentos conta como duas exigências.
Responda no mesmo formato JSON (traz_exigencias, exigencias), só com as que faltam; lista vazia se não falta nada.
Cada exigência: categoria, documento, descricao (até 200 caracteres) e trecho (copiado sem mudar nenhuma palavra, de 5 a 40 palavras).`;

async function revisar(paginasCruas, encontradas, log) {
  const paginas = ex.semPlanilhas(paginasCruas);
  const lista = encontradas
    .map((e) => `- ${e.documento}: ${e.descricao}`)
    .join("\n");
  const dados = await pedir(paginas, `${REVISAO}\n\nJá encontradas:\n${lista}`);
  log.revisao_brutas = dados?.exigencias?.length ?? null;
  const v = ex.validarResposta(dados, paginas);
  log.revisao_recusadas = v?.recusadas.length ?? null;
  return v?.exigencias ?? [];
}

const SECAO = 12;
async function lerPorSecoes(paginasCruas, log) {
  const todas = [];
  log.secoes = [];
  for (let i = 0; i < paginasCruas.length; i += SECAO) {
    const fatia = paginasCruas.slice(Math.max(0, i - 1), i + SECAO);
    const offset = Math.max(0, i - 1);
    const paginas = ex.semPlanilhas(fatia);
    const dados = await pedir(paginas, ex.INSTRUCOES, offset);
    const v = ex.validarResposta(dados, paginas);
    log.secoes.push({
      de: offset + 1,
      ate: offset + fatia.length,
      brutas: dados?.exigencias?.length ?? null,
      aceitas: v?.exigencias.length ?? null,
      recusadas: v?.recusadas.length ?? null,
    });
    for (const e of v?.exigencias ?? [])
      todas.push({ ...e, pagina: e.pagina + offset });
  }
  return todas;
}

function compacto(t) {
  return t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}
function unir(listas) {
  const vistas = new Set();
  const out = [];
  for (const e of listas.flat()) {
    const k = compacto(e.trecho);
    if ([...vistas].some((v) => v.includes(k) || k.includes(v))) continue;
    vistas.add(k);
    out.push(e);
  }
  return out;
}

async function executar(prefixo) {
  const dir = path.join(AMOSTRA, prefixo);
  const indice = JSON.parse(fs.readFileSync(path.join(dir, "indice.json")));
  const log = { prefixo, variante: VARIANTE, run: RUN, arquivos: [] };
  let exigencias = [];
  let situacao = "sem_exigencias";
  const inicio = Date.now();

  if (VARIANTE === "D") {
    const listas = [];
    for (const a of vigentes(indice)) {
      const l = { seq: a.seq, titulo: a.titulo };
      const v = await lerComoHoje(paginasDe(dir, a.seq), l);
      l.aceitas = v?.exigencias.length ?? null;
      log.arquivos.push(l);
      if (v?.traz_exigencias)
        listas.push(v.exigencias.map((e) => ({ ...e, seq: a.seq })));
    }
    exigencias = unir(listas);
    situacao = exigencias.length ? "lidas" : "sem_exigencias";
  } else {
    for (const a of candidatos(indice)) {
      const l = { seq: a.seq, titulo: a.titulo };
      log.arquivos.push(l);
      const paginas = paginasDe(dir, a.seq);
      if (!paginas) {
        l.erro = a.erro;
        continue;
      }
      const v = await lerComoHoje(paginas, l);
      l.aceitas = v?.exigencias.length ?? null;
      if (!(v?.traz_exigencias && v.exigencias.length > 0)) continue;
      situacao = "lidas";
      let base = v.exigencias.map((e) => ({ ...e, seq: a.seq }));
      if (VARIANTE === "B" || VARIANTE === "NB") {
        const extras = await revisar(paginas, base, l);
        l.extras = extras.length;
        base = unir([
          base,
          extras.map((e) => ({ ...e, seq: a.seq, da_revisao: true })),
        ]);
      }
      if (VARIANTE === "C") {
        base = unir([
          (await lerPorSecoes(paginas, l)).map((e) => ({ ...e, seq: a.seq })),
        ]);
      }
      exigencias = base;
      break;
    }
  }
  log.segundos = Math.round((Date.now() - inicio) / 1000);
  const out = { ...log, situacao, exigencias };
  fs.mkdirSync(path.join(dir, "variantes"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "variantes", `${VARIANTE}-${RUN}.json`),
    JSON.stringify(out, null, 1),
  );
  console.log(
    prefixo,
    VARIANTE,
    RUN,
    situacao,
    exigencias.length,
    `${log.segundos}s`,
    JSON.stringify(log.arquivos.map(({ titulo, ...r }) => r)),
  );
}

(async () => {
  for (const p of PREFIXOS) {
    try {
      await executar(p);
    } catch (e) {
      console.log(p, VARIANTE, RUN, "ERRO", e.name, e.message);
    }
  }
})();
