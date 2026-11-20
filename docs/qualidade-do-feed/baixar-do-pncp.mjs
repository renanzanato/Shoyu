// Ferramenta de medição (não é código da aplicação): baixa do PNCP, ao
// vivo, o JSON cru de cada edital (a compra, os itens e os arquivos) e
// grava um arquivo por edital, com o horário do download. São as fixtures
// reproduzíveis de tests/fixtures/qualidade-do-feed/pncp-AAAA-MM-DD/.
//
// Uso:
//   node docs/qualidade-do-feed/baixar-do-pncp.mjs pasta_de_saida \
//     07237373000120-1-000084/2025 82575812000120-1-000336/2026 ...
import fs from "node:fs";
import path from "node:path";

const [, , saida, ...numeros] = process.argv;
const CABECALHOS = { "User-Agent": "Mozilla/5.0 (compatible; Shoyu)" };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

// O PNCP devolve 429 com mais de 2 chamadas em paralelo: uma por vez, e
// repete com espera.
async function doPncp(url, tentativa = 0) {
  const resposta = await fetch(url, {
    headers: CABECALHOS,
    signal: AbortSignal.timeout(60_000),
  });

  if (resposta.status === 429 && tentativa < 6) {
    await esperar(15_000 * (tentativa + 1));
    return doPncp(url, tentativa + 1);
  }

  const texto = await resposta.text();

  return {
    url,
    status: resposta.status,
    corpo: texto ? JSON.parse(texto) : null,
  };
}

fs.mkdirSync(saida, { recursive: true });

for (const numero of numeros) {
  const [, cnpj, seq, ano] = /^(\d{14})-\d-(\d{6})\/(\d{4})$/.exec(numero);
  const sequencial = Number(seq);
  const base = `https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}`;
  const baixadoEm = new Date().toISOString();
  const compra = await doPncp(
    `https://pncp.gov.br/api/consulta/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}`,
  );
  const itens = await doPncp(`${base}/itens?pagina=1&tamanhoPagina=1000`);
  const arquivos = await doPncp(`${base}/arquivos?pagina=1&tamanhoPagina=100`);
  const nome = numero.replace("/", "-");

  fs.writeFileSync(
    path.join(saida, `${nome}.json`),
    `${JSON.stringify(
      {
        numero_controle_pncp: numero,
        baixado_em: baixadoEm,
        compra,
        itens,
        arquivos,
      },
      null,
      2,
    )}\n`,
  );
  console.error(
    `${numero} ${compra.status} ${compra.corpo?.situacaoCompraNome} itens=${itens.corpo?.length} arquivos=${arquivos.corpo?.length}`,
  );
}
