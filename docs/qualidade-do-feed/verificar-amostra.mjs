// Ferramenta de medição (não é código da aplicação): compara a amostra do
// feed com o PNCP ao vivo e a página da plataforma de origem. Ver README.md.
// Uso: node verificar-amostra.mjs amostra.txt resultado.json
import fs from "node:fs";

const [, , entrada, saida] = process.argv;
const linhas = fs
  .readFileSync(entrada, "utf8")
  .split("\n")
  .filter((l) => l.includes("|"));
const campos = [
  "estrato",
  "ncp",
  "cnpj",
  "ano",
  "seq",
  "modalidade",
  "situacao_feed",
  "abertura_feed",
  "encerramento_feed",
  "atualizacao_global_feed",
  "atualizado_em_feed",
  "link_origem",
  "orgao",
  "uf",
];
const amostra = linhas.map((l) =>
  Object.fromEntries(l.split("|").map((v, i) => [campos[i], v])),
);

const UA = { "User-Agent": "Mozilla/5.0 (verificacao de qualidade)" };

async function json(url, tentativa = 0) {
  const r = await json1(url);
  if (r.status === 429 && tentativa < 6) {
    await new Promise((ok) => setTimeout(ok, 15000 * (tentativa + 1)));
    return json(url, tentativa + 1);
  }
  return r;
}

async function json1(url) {
  const inicio = Date.now();
  try {
    const r = await fetch(url, {
      headers: UA,
      signal: AbortSignal.timeout(60000),
    });
    const texto = await r.text();
    let corpo = null;
    try {
      corpo = texto ? JSON.parse(texto) : null;
    } catch {}
    return { status: r.status, corpo, ms: Date.now() - inicio };
  } catch (e) {
    return { status: "erro", erro: String(e), ms: Date.now() - inicio };
  }
}

const PALAVRAS =
  /(homologad|adjudicad|encerrad|finalizad|conclu[ií]d|em disputa|em an[aá]lise|habilita[cç][aã]o|julgamento|recurso|revogad|anulad|suspens|fracassad|desert|aberta|recebendo propostas|em andamento|publicad)/gi;

async function origem(link) {
  if (!link) return { status: "sem_link" };
  const url = /^https?:\/\//.test(link) ? link : `https://${link}`;
  if (!/^https?:\/\/[^\s@]+$/.test(url))
    return { status: "link_invalido", url };
  try {
    const r = await fetch(url, {
      headers: UA,
      redirect: "follow",
      signal: AbortSignal.timeout(30000),
    });
    const html = await r.text();
    const texto = html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
    const titulo = (html.match(/<title[^>]*>([^<]*)/i) || [])[1]?.trim();
    const achadas = {};
    for (const m of texto.matchAll(PALAVRAS)) {
      const k = m[0].toLowerCase();
      if (!achadas[k])
        achadas[k] = texto
          .slice(Math.max(0, m.index - 80), m.index + 80)
          .trim();
    }
    return {
      status: r.status,
      url_final: r.url,
      titulo,
      tamanho_texto: texto.length,
      spa: texto.trim().length < 400,
      palavras: achadas,
    };
  } catch (e) {
    return { status: "erro", url, erro: String(e) };
  }
}

async function verificar(e) {
  const base = `https://pncp.gov.br/api/pncp/v1/orgaos/${e.cnpj}/compras/${e.ano}/${e.seq}`;
  const [compra, itens, historico, orig] = await Promise.all([
    json(
      `https://pncp.gov.br/api/consulta/v1/orgaos/${e.cnpj}/compras/${e.ano}/${e.seq}`,
    ),
    json(`${base}/itens?pagina=1&tamanhoPagina=500`),
    json(`${base}/historico?pagina=1&tamanhoPagina=100`),
    origem(e.link_origem),
  ]);
  const c = compra.corpo || {};
  const lista = Array.isArray(itens.corpo) ? itens.corpo : [];
  const situacaoItens = {};
  for (const i of lista) {
    const k = i.situacaoCompraItemNome ?? String(i.situacaoCompraItem);
    situacaoItens[k] = (situacaoItens[k] || 0) + 1;
  }
  const hist = Array.isArray(historico.corpo)
    ? historico.corpo
    : historico.corpo?.data;
  return {
    ...e,
    verificado_em: new Date().toISOString(),
    url_publica_pncp: `https://pncp.gov.br/app/editais/${e.cnpj}/${e.ano}/${e.seq}`,
    pncp: {
      status: compra.status,
      ms: compra.ms,
      situacao: c.situacaoCompraNome,
      abertura: c.dataAberturaProposta,
      encerramento: c.dataEncerramentoProposta,
      atualizacao_global: c.dataAtualizacaoGlobal,
      link_origem: c.linkSistemaOrigem,
      modo_disputa: c.modoDisputaNome,
      valor_homologado: c.valorTotalHomologado,
      existe_resultado: c.existeResultado,
      informacao_complementar: c.informacaoComplementar,
      objeto: c.objetoCompra?.slice(0, 200),
      numero_compra: c.numeroCompra,
    },
    itens: {
      status: itens.status,
      total: lista.length,
      situacao: situacaoItens,
      com_resultado: lista.filter((i) => i.temResultado).length,
    },
    historico: {
      status: historico.status,
      eventos: (hist || []).map((h) => ({
        quando: h.logManutencaoDataInclusao ?? h.dataInclusao,
        tipo: `${h.tipoLogManutencaoNome} ${h.categoriaLogManutencaoNome}`,
        item: h.itemNumero,
        documento: h.documentoTitulo
          ? `${h.documentoTipo}: ${h.documentoTitulo}`
          : undefined,
        justificativa: h.justificativa,
      })),
    },
    origem: orig,
  };
}

const resultados = [];
const fila = [...amostra];
await Promise.all(
  Array.from({ length: 2 }, async () => {
    while (fila.length) {
      const e = fila.shift();
      const r = await verificar(e);
      resultados.push(r);
      console.error(
        `${r.ncp} pncp=${r.pncp.status} sit=${r.pncp.situacao} itens=${JSON.stringify(r.itens.situacao)} origem=${r.origem.status}`,
      );
    }
  }),
);
fs.writeFileSync(saida, JSON.stringify(resultados, null, 2));
