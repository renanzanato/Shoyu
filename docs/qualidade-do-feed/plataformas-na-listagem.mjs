// Ferramenta de medição (não é código da aplicação): quanto do feed vai
// para cada plataforma de origem, direto na listagem "propostas abertas"
// do PNCP (a mesma que a coleta lê), por modalidade. É o que prioriza qual
// plataforma integrar primeiro (docs/fase-na-origem.md).
//
// Uso: node docs/qualidade-do-feed/plataformas-na-listagem.mjs [paginas=6] [pasta=docs/qualidade-do-feed]
// Lê as `paginas` primeiras páginas de 50 de cada modalidade, em série, e
// grava AAAA-MM-DD-plataformas-na-listagem.json. O PNCP devolve 429 com
// mais de 2 chamadas em paralelo: aqui é uma por vez, repetindo com espera.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const faseNaOrigem = require("../../models/fase-na-origem.js");

const MODALIDADES = {
  6: "Pregão - Eletrônico",
  4: "Concorrência - Eletrônica",
  8: "Dispensa",
};
const PAGINAS = Number(process.argv[2] ?? 6);
const PASTA = process.argv[3] ?? "docs/qualidade-do-feed";

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// O nome da plataforma: a que o Shoyu lê, a conhecida sem integração, ou
// o endereço.
function plataformaDoLink(link) {
  const lida = faseNaOrigem.plataforma(link?.trim());

  if (lida) return lida.nome;

  const fora = faseNaOrigem.semIntegracao(link);

  if (fora.motivo === "sem_link") return "(sem link)";
  if (fora.motivo === "link_invalido") return "(link inválido)";

  return fora.plataforma;
}

async function pagina(modalidade, numero) {
  const url = new URL(
    "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta",
  );

  url.searchParams.set("dataFinal", "20271231");
  url.searchParams.set("codigoModalidadeContratacao", modalidade);
  url.searchParams.set("pagina", numero);
  url.searchParams.set("tamanhoPagina", 50);

  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(60_000) });

    if (resposta.status === 204) return { data: [], totalRegistros: 0 };
    if (resposta.ok) return resposta.json();

    // 429 e 5xx: espera e repete.
    await esperar(10_000 * tentativa);
  }

  throw new Error(`O PNCP não respondeu: ${url}`);
}

const medicao = {
  verificado_em: new Date().toISOString(),
  paginas_por_modalidade: PAGINAS,
  modalidades: {},
};

for (const [codigo, nome] of Object.entries(MODALIDADES)) {
  const contagem = {};
  let total = null;
  let amostra = 0;

  for (let numero = 1; numero <= PAGINAS; numero++) {
    const resultado = await pagina(codigo, numero);

    total ??= resultado.totalRegistros;

    for (const edital of resultado.data) {
      const plataforma = plataformaDoLink(edital.linkSistemaOrigem);

      contagem[plataforma] = (contagem[plataforma] ?? 0) + 1;
      amostra++;
    }

    if (resultado.data.length < 50) break;

    await esperar(2000);
  }

  medicao.modalidades[nome] = {
    total_na_listagem: total,
    amostra,
    por_plataforma: Object.fromEntries(
      Object.entries(contagem).sort((a, b) => b[1] - a[1]),
    ),
  };
}

const arquivo = path.join(
  PASTA,
  `${medicao.verificado_em.slice(0, 10)}-plataformas-na-listagem.json`,
);

fs.writeFileSync(arquivo, `${JSON.stringify(medicao, null, 2)}\n`);

for (const [
  nome,
  { total_na_listagem, amostra, por_plataforma },
] of Object.entries(medicao.modalidades)) {
  console.log(`\n${nome}: ${amostra} de ${total_na_listagem}`);

  for (const [plataforma, quantos] of Object.entries(por_plataforma).slice(
    0,
    12,
  )) {
    console.log(
      `  ${plataforma.padEnd(36)} ${String(quantos).padStart(4)}  ${((100 * quantos) / amostra).toFixed(1)}%`,
    );
  }
}

console.log(`\nGravado em ${arquivo}`);
