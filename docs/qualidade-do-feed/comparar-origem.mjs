// Ferramenta de medição (não é código da aplicação): compara, numa amostra
// de editais BLL/BNC que o PNCP lista como recebendo propostas, o que a
// integração do Shoyu conclui (infra/origem.js + models/fase-na-origem.js)
// com o que a tela da plataforma mostra ao fornecedor, aberta num Chromium
// (Playwright), com os scripts da página rodando.
//
// Uso: node docs/qualidade-do-feed/comparar-origem.mjs [quantos=20] [pasta=docs/qualidade-do-feed]
// Grava AAAA-MM-DD-comparacao-origem.json e imprime a tabela.
//
// Confere, para cada edital:
// - o texto do status e o fim do recebimento lidos pela integração são os
//   da tela (campos STATUS e FIM REC. PROPOSTA);
// - a página é do mesmo processo do PNCP (PROCESSO e NÚMERO na tela);
// - o estado que o Shoyu daria. Gate: nenhuma confirmação ("aceitando" ou
//   "nao_aceitando") com texto, prazo ou processo diferentes da tela.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const origem = require("../../infra/origem.js");
const faseNaOrigem = require("../../models/fase-na-origem.js");

const QUANTOS = Number(process.argv[2] ?? 20);
const PASTA = process.argv[3] ?? "docs/qualidade-do-feed";
const MODALIDADES = [6, 4, 8];

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function doPncp(url) {
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(60_000) });

    if (resposta.status === 204) return { data: [] };
    if (resposta.ok) return resposta.json();

    await esperar(10_000 * tentativa);
  }

  throw new Error(`O PNCP não respondeu: ${url}`);
}

// Os editais BLL/BNC das primeiras páginas da listagem de propostas
// abertas do PNCP.
async function amostra() {
  const encontrados = [];

  for (const modalidade of MODALIDADES) {
    for (
      let pagina = 1;
      pagina <= 10 && encontrados.length < QUANTOS;
      pagina++
    ) {
      const url = new URL(
        "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta",
      );

      url.searchParams.set("dataFinal", "20271231");
      url.searchParams.set("codigoModalidadeContratacao", modalidade);
      url.searchParams.set("pagina", pagina);
      url.searchParams.set("tamanhoPagina", 50);

      const { data } = await doPncp(url);

      for (const edital of data) {
        const link = edital.linkSistemaOrigem?.trim();
        const plataforma = faseNaOrigem.plataforma(link);

        if (plataforma && plataforma.id !== "portal_de_compras_publicas") {
          encontrados.push({
            numero_controle_pncp: edital.numeroControlePNCP,
            link,
            plataforma: plataforma.nome,
            pncp: {
              situacao: edital.situacaoCompraNome,
              numero_compra: edital.numeroCompra,
              processo: edital.processo,
              encerramento: edital.dataEncerramentoProposta,
            },
          });
        }
      }

      if (data.length < 50) break;

      await esperar(2000);
    }
  }

  return encontrados.slice(0, QUANTOS);
}

function iso(data) {
  return data ? new Date(data).toISOString() : null;
}

// "23/11/2026 12:00" na tela, em Brasília.
function dataDaTela(texto) {
  const partes = /(\d{2})\/(\d{2})\/(\d{4})\D+(\d{2}):(\d{2})/.exec(
    texto ?? "",
  );

  if (!partes) return null;

  const [, dia, mes, ano, hora, minuto] = partes;

  return new Date(
    `${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`,
  ).toISOString();
}

async function naIntegracao(caso) {
  try {
    const { html } = await origem.baixar(caso.link);
    const lida = faseNaOrigem.ler(caso.link, html, {
      edital: {
        numero_compra: caso.pncp.numero_compra,
        processo: caso.pncp.processo,
      },
    });

    return { ...lida, encerramento: iso(lida.encerramento) };
  } catch (falha) {
    return {
      estado: "nao_confirmado",
      fase: "desconhecida",
      texto: null,
      encerramento: null,
      motivo: falha.motivo ?? "link_indisponivel",
    };
  }
}

async function naTela(contexto, caso) {
  const pagina = await contexto.newPage();
  const verificadoEm = new Date().toISOString();

  try {
    await pagina.goto(caso.link, { waitUntil: "networkidle", timeout: 60_000 });

    const valor = async (id) =>
      (
        await pagina
          .locator(`#${id}`)
          .first()
          .inputValue({ timeout: 5000 })
          .catch(() => null)
      )
        ?.replace(/\s+/g, " ")
        .trim() || null;

    return {
      verificado_em: verificadoEm,
      status: await valor("Status"),
      fim_rec_proposta: dataDaTela(await valor("ProposalAnalysisStart")),
      numero: await valor("Number"),
      processo: await valor("AdmNumber"),
    };
  } catch (erro) {
    return { verificado_em: verificadoEm, erro: String(erro).slice(0, 200) };
  } finally {
    await pagina.close();
  }
}

function confere(integracao, tela, pncp) {
  if (tela.erro) return { confere: null, porque: "a tela não abriu" };

  const problemas = [];

  if (integracao.texto !== tela.status) problemas.push("status diferente");
  if (integracao.encerramento !== tela.fim_rec_proposta) {
    problemas.push("prazo diferente");
  }

  const mesmoProcesso =
    (tela.processo ?? "").replace(/\D/g, "").replace(/^0+/, "") ===
    (pncp.processo ?? "").replace(/\D/g, "").replace(/^0+/, "");

  if (
    ["aceitando", "nao_aceitando"].includes(integracao.estado) &&
    !mesmoProcesso
  ) {
    problemas.push("confirmou a página de outro processo");
  }

  // Inconclusivo com a tela legível não é erro de confirmação: o Shoyu só
  // não promoveu o que não conhecia.
  if (integracao.estado === "nao_confirmado") {
    return { confere: true, porque: `não confirmado (${integracao.motivo})` };
  }

  return problemas.length === 0
    ? { confere: true, porque: null }
    : { confere: false, porque: problemas.join(", ") };
}

const casos = await amostra();
const navegador = await chromium.launch();
const contexto = await navegador.newContext({
  locale: "pt-BR",
  timezoneId: "America/Sao_Paulo",
});
const registro = {
  verificado_em: new Date().toISOString(),
  quantos: casos.length,
  casos: [],
};

for (const caso of casos) {
  const integracao = await naIntegracao(caso);
  const tela = await naTela(contexto, caso);
  const resultado = confere(integracao, tela, caso.pncp);

  registro.casos.push({ ...caso, integracao, tela, ...resultado });
  await esperar(1000);
}

await navegador.close();

registro.resumo = {
  confirmados: registro.casos.filter((c) =>
    ["aceitando", "nao_aceitando"].includes(c.integracao.estado),
  ).length,
  nao_confirmados: registro.casos.filter(
    (c) => c.integracao.estado === "nao_confirmado",
  ).length,
  divergem_da_tela: registro.casos.filter((c) => c.confere === false).length,
  tela_nao_abriu: registro.casos.filter((c) => c.confere === null).length,
  // O PNCP lista como recebendo propostas, a plataforma confirma que não.
  divergem_do_pncp: registro.casos.filter(
    (c) => c.integracao.estado === "nao_aceitando",
  ).length,
};

const arquivo = path.join(
  PASTA,
  `${registro.verificado_em.slice(0, 10)}-comparacao-origem.json`,
);

fs.writeFileSync(arquivo, `${JSON.stringify(registro, null, 2)}\n`);

for (const c of registro.casos) {
  console.log(
    [
      c.numero_controle_pncp.padEnd(30),
      (c.tela.status ?? c.tela.erro ?? "").padEnd(24),
      c.integracao.estado.padEnd(15),
      c.confere === false ? `DIVERGE: ${c.porque}` : (c.porque ?? "ok"),
    ].join(" "),
  );
}

console.log(registro.resumo);
console.log(`Gravado em ${arquivo}`);

process.exitCode = registro.resumo.divergem_da_tela === 0 ? 0 : 1;
