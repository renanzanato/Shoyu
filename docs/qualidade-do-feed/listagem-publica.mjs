// Ferramenta de medição (não é código da aplicação): lê as primeiras
// páginas da listagem pública de propostas abertas do PNCP
// (/contratacoes/proposta, a mesma que a coleta usa, com o mesmo dataFinal:
// daqui a um ano) e conta quantos editais vêm com a situação Revogada,
// Anulada ou Suspensa. A listagem diz "propostas abertas", mas a situação
// da compra não entra no filtro dela.
//
// Uso:
//   node docs/qualidade-do-feed/listagem-publica.mjs saida.json [paginas] [tamanho]
// Padrão: 6 páginas de 50 (300 editais).
import fs from "node:fs";

const [, , saida, paginas = "6", tamanho = "50"] = process.argv;
const SEM_PROPOSTA = { 2: "Revogada", 3: "Anulada", 4: "Suspensa" };
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

function daquiUmAno(agora = new Date()) {
  const [ano, mes, dia] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  })
    .format(agora)
    .split("-")
    .map(Number);

  return new Date(Date.UTC(ano + 1, mes - 1, dia))
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");
}

async function pagina(numero, tentativa = 0) {
  const url = new URL(
    "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta",
  );
  url.searchParams.set("dataFinal", daquiUmAno());
  url.searchParams.set("pagina", numero);
  url.searchParams.set("tamanhoPagina", tamanho);

  const resposta = await fetch(url, {
    signal: AbortSignal.timeout(60_000),
  });

  if (resposta.status === 429 && tentativa < 6) {
    await esperar(15_000 * (tentativa + 1));
    return pagina(numero, tentativa + 1);
  }

  return { url: url.toString(), corpo: await resposta.json() };
}

const inicio = new Date().toISOString();
const editais = [];
let totalNaListagem = null;
const urls = [];

for (let numero = 1; numero <= Number(paginas); numero += 1) {
  const { url, corpo } = await pagina(numero);
  urls.push(url);
  totalNaListagem = corpo.totalRegistros;
  editais.push(...corpo.data);
}

const semProposta = editais
  .filter((e) => SEM_PROPOSTA[e.situacaoCompraId])
  .map((e) => ({
    numero_controle_pncp: e.numeroControlePNCP,
    situacao: e.situacaoCompraNome,
    modalidade: e.modalidadeNome,
    abertura: e.dataAberturaProposta,
    encerramento: e.dataEncerramentoProposta,
    link_pncp: `https://pncp.gov.br/app/editais/${e.orgaoEntidade.cnpj}/${e.anoCompra}/${e.sequencialCompra}`,
  }));

const resultado = {
  medido_em: { inicio, fim: new Date().toISOString() },
  urls,
  total_na_listagem: totalNaListagem,
  lidos: editais.length,
  sem_proposta: semProposta.length,
  proporcao: Number(((semProposta.length / editais.length) * 100).toFixed(1)),
  por_situacao: Object.fromEntries(
    Object.values(SEM_PROPOSTA).map((nome) => [
      nome,
      semProposta.filter((e) => e.situacao === nome).length,
    ]),
  ),
  editais: semProposta,
};

fs.writeFileSync(saida, `${JSON.stringify(resultado, null, 2)}\n`);
console.error(
  `${resultado.sem_proposta}/${resultado.lidos} (${resultado.proporcao}%) Revogada, Anulada ou Suspensa; listagem com ${totalNaListagem}`,
);
