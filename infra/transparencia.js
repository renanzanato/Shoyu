// Sanções de empresas no Portal da Transparência (CGU): o CEIS (empresas
// inidôneas e impedidas de licitar) e o CNEP (punidas pela Lei
// Anticorrupção). Só a chamada à API, sem regra de negócio: se a sanção
// ainda vale e como mostrar fica em models/sancoes.js.
//
// A API pede uma chave gratuita, pedida com e-mail em
// https://portaldatransparencia.gov.br/api-de-dados/cadastrar-email, no
// cabeçalho chave-api-dados. Ela vem de TRANSPARENCIA_API_KEY.
// Ver docs/sancoes-ceis-cnep.md.
const URL_DA_API = "https://api.portaldatransparencia.gov.br/api-de-dados/";

const CADASTROS = ["ceis", "cnep"];

const TEMPO_MAXIMO_DA_CHAMADA_MS = 15_000;

// Uma empresa com mais páginas que isso de sanções é caso raro; para não
// ficar preso num laço se a API repetir a página.
const PAGINAS_NO_MAXIMO = 10;

class ErroTransparenciaNaoConfigurada extends Error {
  constructor() {
    super("Consulta de sanções não configurada: defina TRANSPARENCIA_API_KEY.");
    this.name = "ErroTransparenciaNaoConfigurada";
  }
}

// A API não respondeu, respondeu com erro ou recusou a chave.
class ErroTransparenciaIndisponivel extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroTransparenciaIndisponivel";
  }
}

function configurada() {
  return Boolean(process.env.TRANSPARENCIA_API_KEY);
}

function soDigitosELetras(texto) {
  return String(texto ?? "")
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase();
}

// "10/03/2026" (ou "2026-03-10") vira "2026-03-10"; o resto vira null.
function data(texto) {
  if (typeof texto !== "string") return null;

  const brasileira = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (brasileira) return `${brasileira[3]}-${brasileira[2]}-${brasileira[1]}`;

  const iso = texto.match(/^(\d{4}-\d{2}-\d{2})/);

  return iso ? iso[1] : null;
}

function converter(registro, cadastro) {
  return {
    cadastro: cadastro.toUpperCase(),
    tipo:
      registro.tipoSancao?.descricaoPortal ??
      registro.tipoSancao?.descricaoResumida ??
      null,
    orgao: registro.orgaoSancionador?.nome ?? null,
    inicio: data(registro.dataInicioSancao),
    fim: data(registro.dataFimSancao),
    abrangencia: registro.abrangenciaDefinidaDecisaoJudicial || null,
    link: registro.linkPublicacao || null,
  };
}

// O CNPJ do registro: o da pessoa ou, se vier vazio (a API manda "" em vez
// de omitir), o do sancionado.
function cnpjDoRegistro(registro) {
  return soDigitosELetras(
    registro.pessoa?.cnpjFormatado || registro.sancionado?.codigoFormatado,
  );
}

async function pedirPagina(cadastro, cnpj, pagina) {
  const url = new URL(cadastro, URL_DA_API);

  url.searchParams.set("codigoSancionado", cnpj);
  url.searchParams.set("pagina", String(pagina));

  let resposta;

  try {
    resposta = await fetch(url.toString(), {
      headers: {
        accept: "application/json",
        "chave-api-dados": process.env.TRANSPARENCIA_API_KEY,
      },
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (erro) {
    throw new ErroTransparenciaIndisponivel(
      `O Portal da Transparência não respondeu (${erro.message}).`,
    );
  }

  if (!resposta.ok) {
    throw new ErroTransparenciaIndisponivel(
      `O Portal da Transparência respondeu ${resposta.status}.`,
    );
  }

  const corpo = await resposta.json().catch(() => null);

  if (!Array.isArray(corpo)) {
    throw new ErroTransparenciaIndisponivel(
      "O Portal da Transparência respondeu fora do formato.",
    );
  }

  return corpo;
}

async function consultarCadastro(cadastro, cnpj) {
  const registros = [];

  for (let pagina = 1; pagina <= PAGINAS_NO_MAXIMO; pagina++) {
    const daPagina = await pedirPagina(cadastro, cnpj, pagina);

    if (daPagina.length === 0) break;

    registros.push(...daPagina);
  }

  return registros
    .filter((registro) => cnpjDoRegistro(registro) === cnpj)
    .map((registro) => converter(registro, cadastro));
}

// Todas as sanções do CNPJ no CEIS e no CNEP, ativas ou não:
// [{ cadastro, tipo, orgao, inicio, fim, abrangencia, link }], com as datas
// em AAAA-MM-DD. Só as do próprio CNPJ (não as de outras filiais). Lança
// ErroTransparenciaNaoConfigurada e ErroTransparenciaIndisponivel.
async function consultarSancoes(cnpj) {
  if (!configurada()) throw new ErroTransparenciaNaoConfigurada();

  const limpo = soDigitosELetras(cnpj);
  const porCadastro = await Promise.all(
    CADASTROS.map((cadastro) => consultarCadastro(cadastro, limpo)),
  );

  return porCadastro.flat();
}

exports.configurada = configurada;
exports.consultarSancoes = consultarSancoes;
exports.ErroTransparenciaNaoConfigurada = ErroTransparenciaNaoConfigurada;
exports.ErroTransparenciaIndisponivel = ErroTransparenciaIndisponivel;
