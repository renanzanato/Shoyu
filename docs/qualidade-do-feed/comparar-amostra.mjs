// Ferramenta de medição (não é código da aplicação): compara os editais da
// amostra do feed com o PNCP ao vivo e com a plataforma de origem, e grava
// o registro completo de cada um (registro.js, README.md).
//
// Uso (banco no ar: npm run services:up):
//   node --env-file=.env.development docs/qualidade-do-feed/comparar-amostra.mjs \
//     docs/qualidade-do-feed/2026-11-19-amostra.json \
//     docs/qualidade-do-feed/AAAA-MM-DD-registro.json
//
// A entrada é uma amostra já sorteada (amostra.sql); dela só sai o número
// de controle. O feed é lido do banco; o PNCP e a origem, ao vivo. As
// páginas que o Shoyu lê (models/fase-na-origem.js) são baixadas como a
// aplicação baixa; as outras, abertas num Chromium headless. Nenhum
// captcha nem desafio do Cloudflare é contornado: o resultado registra o
// bloqueio.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const registro = require("./registro.js");
const database = require("../../infra/database.js");
const origemHttp = require("../../infra/origem.js");
const faseNaOrigem = require("../../models/fase-na-origem.js");
const {
  avaliarElegibilidade,
  TEXTOS,
} = require("../../models/elegibilidade.js");
const { chromium } = require("@playwright/test");

const [, , entrada, saida] = process.argv;
const numeros = JSON.parse(fs.readFileSync(entrada, "utf8")).map(
  (e) => e.ncp ?? e.numero_controle_pncp,
);

const CABECALHOS = { "User-Agent": "Mozilla/5.0 (compatible; Shoyu)" };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

// O PNCP devolve 429 com mais de 2 chamadas em paralelo: repete com espera.
async function doPncp(url, tentativa = 0) {
  try {
    const resposta = await fetch(url, {
      headers: CABECALHOS,
      signal: AbortSignal.timeout(60_000),
    });

    if (resposta.status === 429 && tentativa < 6) {
      await esperar(15_000 * (tentativa + 1));
      return doPncp(url, tentativa + 1);
    }

    const texto = await resposta.text();
    let corpo = null;

    try {
      corpo = texto ? JSON.parse(texto) : null;
    } catch {}

    return { status: resposta.status, corpo };
  } catch (erro) {
    if (tentativa < 3) {
      await esperar(5_000);
      return doPncp(url, tentativa + 1);
    }
    return { status: "erro", corpo: null, erro: String(erro) };
  }
}

// "2026-11-25T08:59:00" (Brasília, como o PNCP publica) em ISO UTC.
function deBrasilia(data) {
  if (!data) return null;
  return new Date(
    /[zZ]|[+-]\d{2}:\d{2}$/.test(data) ? data : `${data}-03:00`,
  ).toISOString();
}

function iso(data) {
  return data ? new Date(data).toISOString() : null;
}

function comProtocolo(link) {
  if (!link || !String(link).trim()) return null;
  const limpo = String(link).trim();
  return /^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`;
}

async function doFeed(numero) {
  const resultado = await database.query({
    text: `
      SELECT editais.*,
        (SELECT max(conferido_em) FROM conferencias
          WHERE conferencias.edital_id = editais.id) AS conferido_no_pncp_em,
        (SELECT jsonb_build_object(
            'tipo', atos_da_compra.tipo,
            'numero_controle_pncp', atos_da_compra.numero_controle_pncp,
            'data_assinatura', atos_da_compra.data_assinatura,
            'fornecedor', atos_da_compra.fornecedor)
          FROM atos_da_compra
          WHERE atos_da_compra.numero_controle_pncp_compra = editais.numero_controle_pncp
            AND NOT atos_da_compra.cancelado
          ORDER BY atos_da_compra.data_assinatura DESC NULLS LAST
          LIMIT 1) AS ato_da_compra
      FROM editais
      WHERE numero_controle_pncp = $1`,
    values: [numero],
  });

  return resultado.rows[0] ?? null;
}

async function noPncp(cnpj, ano, seq) {
  const verificadoEm = new Date().toISOString();
  const base = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${seq}`;
  const compra = await doPncp(
    `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpj}/compras/${ano}/${seq}`,
  );
  const itens = await doPncp(`${base}/itens?pagina=1&tamanhoPagina=1000`);
  const arquivos = await doPncp(`${base}/arquivos?pagina=1&tamanhoPagina=100`);

  return { verificadoEm, compra, itens, arquivos };
}

let navegador;

async function noNavegador(url) {
  navegador ??= await chromium.launch();
  const contexto = await navegador.newContext({
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    viewport: { width: 1366, height: 2000 },
  });
  const pagina = await contexto.newPage();
  const lida = { url };

  try {
    const resposta = await pagina.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });
    lida.status = resposta?.status();
    await pagina
      .waitForLoadState("networkidle", { timeout: 20_000 })
      .catch(() => {});
    await pagina.waitForTimeout(4_000);
    lida.url_final = pagina.url();
    lida.titulo = await pagina.title();
    lida.texto = (await pagina.innerText("body").catch(() => "")).slice(
      0,
      20_000,
    );
  } catch (erro) {
    lida.status = "erro";
    lida.erro = String(erro).slice(0, 300);
  } finally {
    await contexto.close();
  }

  return lida;
}

// { verificado_em, como, status_http, resultado, fase, texto, encerramento }
async function naOrigem(url) {
  const verificadoEm = new Date().toISOString();

  if (faseNaOrigem.plataforma(url)) {
    try {
      const pagina = await origemHttp.baixar(url);
      const lida = faseNaOrigem.ler(url, pagina);

      return {
        verificado_em: verificadoEm,
        como: "http",
        plataforma: faseNaOrigem.plataforma(url).nome,
        status_http: 200,
        resultado: "lida",
        fase: lida.fase,
        texto: lida.texto,
        encerramento: iso(lida.encerramento),
      };
    } catch (erro) {
      return {
        verificado_em: verificadoEm,
        como: "http",
        plataforma: faseNaOrigem.plataforma(url).nome,
        status_http: Number(/status (\d+)/.exec(String(erro))?.[1]) || null,
        resultado: "erro",
        fase: "desconhecida",
        texto: String(erro).slice(0, 200),
        encerramento: null,
      };
    }
  }

  const lida = await noNavegador(url);
  const resultado = registro.resultadoDaOrigem(lida);
  const fase =
    resultado === "lida"
      ? registro.faseNoTexto(lida.texto)
      : { fase: "desconhecida", trecho: null };

  return {
    verificado_em: verificadoEm,
    como: "navegador",
    plataforma: null,
    status_http: typeof lida.status === "number" ? lida.status : null,
    resultado,
    fase: fase.fase,
    texto: fase.trecho ?? lida.titulo ?? lida.erro ?? null,
    encerramento: null,
  };
}

function resumoDosItens(lista) {
  const situacao = {};

  for (const item of lista) {
    const nome = item.situacaoCompraItemNome ?? String(item.situacaoCompraItem);
    situacao[nome] = (situacao[nome] ?? 0) + 1;
  }

  return {
    total: lista.length,
    situacao,
    com_resultado: lista.filter((item) => item.temResultado).length,
    em_andamento: lista.filter((item) => item.situacaoCompraItem === 1).length,
  };
}

async function comparar(numero) {
  const [, cnpj, seqComZeros, ano] = /^(\d{14})-\d-(\d{6})\/(\d{4})$/.exec(
    numero,
  );
  const seq = String(Number(seqComZeros));
  const feed = await doFeed(numero);
  const pncpAoVivo = await noPncp(cnpj, ano, seq);
  const compra = pncpAoVivo.compra.corpo ?? {};
  const itens = resumoDosItens(
    Array.isArray(pncpAoVivo.itens.corpo) ? pncpAoVivo.itens.corpo : [],
  );
  const arquivos = Array.isArray(pncpAoVivo.arquivos.corpo)
    ? pncpAoVivo.arquivos.corpo
    : [];

  const pncp = {
    verificado_em: pncpAoVivo.verificadoEm,
    status_http: pncpAoVivo.compra.status,
    situacao: compra.situacaoCompraNome ?? null,
    publicacao: deBrasilia(compra.dataPublicacaoPncp),
    abertura: deBrasilia(compra.dataAberturaProposta),
    encerramento: deBrasilia(compra.dataEncerramentoProposta),
    atualizacao: deBrasilia(
      compra.dataAtualizacaoGlobal ?? compra.dataAtualizacao,
    ),
    valor_homologado: compra.valorTotalHomologado ?? null,
    itens,
    avisos: arquivos.map((a) => ({
      titulo: a.titulo,
      tipo: a.tipoDocumentoNome,
      data_publicacao_pncp: deBrasilia(a.dataPublicacaoPncp),
    })),
  };
  Object.assign(pncp, registro.faseNoPncp(pncp, pncp.verificado_em));

  const linkDoPncp = comProtocolo(compra.linkSistemaOrigem);
  const linkDoFeed = comProtocolo(feed?.link_sistema_origem);
  const urlDaOrigem = linkDoPncp ?? linkDoFeed;
  const origem = urlDaOrigem
    ? await naOrigem(urlDaOrigem)
    : {
        verificado_em: null,
        como: null,
        plataforma: null,
        status_http: null,
        resultado: "sem_link",
        fase: "desconhecida",
        texto: null,
        encerramento: null,
      };

  const modalidade = compra.modalidadeNome ?? feed?.modalidade_nome ?? null;
  const editalParaOShoyu = {
    orgao_cnpj: cnpj,
    ano_compra: Number(ano),
    sequencial_compra: Number(seq),
    modalidade_id: compra.modalidadeId ?? feed?.modalidade_id ?? null,
    situacao_compra_id: compra.situacaoCompraId ?? null,
    link_sistema_origem: urlDaOrigem,
    data_abertura_proposta: pncp.abertura,
    data_encerramento_proposta: pncp.encerramento,
    data_atualizacao: deBrasilia(compra.dataAtualizacao),
    objeto_compra: compra.objetoCompra ?? "",
    informacao_complementar: compra.informacaoComplementar ?? "",
    itens_com_resultado: itens.com_resultado,
    total_itens: itens.total,
    itens_em_andamento: itens.em_andamento,
    ato_da_compra: feed?.ato_da_compra ?? null,
  };
  // A origem entra como a aplicação a usa: só a lida pelo próprio Shoyu.
  const origemParaOShoyu =
    origem.como === "http" && origem.resultado === "lida"
      ? {
          plataforma: origem.plataforma,
          url: urlDaOrigem,
          fase: origem.fase,
          texto: origem.texto,
          encerramento: origem.encerramento,
          conferido_em: origem.verificado_em,
        }
      : null;
  const decisao = avaliarElegibilidade(editalParaOShoyu, {
    agora: new Date(pncp.verificado_em),
    avisos: pncp.avisos,
    origem: origemParaOShoyu,
  });

  const r = {
    numero_controle_pncp: numero,
    modalidade,
    orgao: compra.orgaoEntidade?.razaoSocial ?? feed?.orgao_razao_social,
    uf: compra.unidadeOrgao?.ufSigla ?? feed?.unidade_uf_sigla,
    objeto: (compra.objetoCompra ?? feed?.objeto_compra ?? "").slice(0, 200),
    urls: {
      pncp: `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${seq}`,
      origem: urlDaOrigem,
      motivo_sem_origem: urlDaOrigem
        ? null
        : "O PNCP não informa o link da plataforma de origem (linkSistemaOrigem vazio)",
    },
    feed: feed
      ? {
          situacao: feed.situacao_compra_nome,
          abertura: iso(feed.data_abertura_proposta),
          encerramento: iso(feed.data_encerramento_proposta),
          atualizado_em: iso(feed.atualizado_em),
          conferido_no_pncp_em: iso(feed.conferido_no_pncp_em),
        }
      : {
          situacao: "fora do banco",
          abertura: null,
          encerramento: null,
          atualizado_em: null,
          conferido_no_pncp_em: null,
        },
    pncp,
    origem,
    shoyu: decisao
      ? {
          status: TEXTOS[decisao.status] ?? decisao.status,
          motivo: decisao.motivo,
        }
      : {
          status: "Aberto (sem impedimento)",
          motivo: "Nenhuma regra impede",
        },
  };
  r.fase_observada = registro.faseObservada(r);

  return r;
}

const registros = [];
const fila = [...numeros];

await Promise.all(
  Array.from({ length: 2 }, async () => {
    while (fila.length) {
      const numero = fila.shift();
      const r = await comparar(numero);
      registros.push(r);
      console.error(
        `${numero} pncp=${r.pncp.fase} origem=${r.origem.resultado}/${r.origem.fase} observada=${r.fase_observada.fase} shoyu=${r.shoyu.status}`,
      );
    }
  }),
);

await navegador?.close();
await database.end?.();

registros.sort(
  (a, b) =>
    numeros.indexOf(a.numero_controle_pncp) -
    numeros.indexOf(b.numero_controle_pncp),
);
fs.writeFileSync(saida, `${JSON.stringify(registros, null, 2)}\n`);
console.error(`${registros.length} registros em ${saida}`);
