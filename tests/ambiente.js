// O que a suíte precisa do ambiente de teste e o servidor de aplicação não
// chama: URL, trava antes de escrever no banco e conferência de que o
// servidor no ar é o de teste. A resolução em si fica em
// infra/ambiente-de-teste.js (jest.config, Playwright e os scripts).
const {
  CABECALHO_BANCO_DE_TESTE,
  ErroAmbienteDeTeste,
  resolverAmbienteDeTeste,
  validarNomeDoBancoDeTeste,
} = require("../infra/ambiente-de-teste.js");

function urlDeTeste(opcoes) {
  return resolverAmbienteDeTeste(opcoes).urlDeTeste;
}

function bancoDaUrl(valor) {
  if (valor === undefined || valor === null || String(valor).trim() === "") {
    return null;
  }

  let url;
  try {
    url = new URL(valor);
  } catch {
    throw new ErroAmbienteDeTeste("DATABASE_URL inválida.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ErroAmbienteDeTeste(
      "DATABASE_URL precisa usar o protocolo postgres:// ou postgresql://.",
    );
  }

  const banco = decodeURIComponent(url.pathname.replace(/^\/+/, ""));

  if (!banco) {
    throw new ErroAmbienteDeTeste(
      "DATABASE_URL de teste precisa informar o nome do banco.",
    );
  }

  return banco;
}

// Confere que o processo aponta para um banco de teste e que POSTGRES_DB e
// DATABASE_URL concordam. Devolve o nome do banco.
function exigirBancoDeTeste(opcoes = {}) {
  const env = opcoes.env ?? process.env;
  const banco = validarNomeDoBancoDeTeste(env.POSTGRES_DB, opcoes);
  const bancoUrl = bancoDaUrl(env.DATABASE_URL);

  if (bancoUrl) {
    validarNomeDoBancoDeTeste(bancoUrl, opcoes);

    if (bancoUrl !== banco) {
      throw new ErroAmbienteDeTeste(
        `Divergência entre POSTGRES_DB ("${banco}") e DATABASE_URL ("${bancoUrl}").`,
      );
    }
  }

  return banco;
}

// Falha com mensagem clara se o servidor no ar não é o de teste (o de
// desenvolvimento na porta 3000 não manda o cabeçalho do banco de teste).
async function verificarServidorDeTeste(opcoes = {}) {
  const {
    fetchImpl = globalThis.fetch,
    timeoutMs = 5000,
    env = process.env,
    envDev,
  } = opcoes;

  let baseUrl = opcoes.url;
  let bancoEsperado = opcoes.bancoEsperado;

  if (!baseUrl || !bancoEsperado) {
    const ambiente = resolverAmbienteDeTeste({ env, envDev });
    baseUrl = baseUrl || ambiente.urlDeTeste;
    bancoEsperado = bancoEsperado || ambiente.bancoDeTeste;
  }

  baseUrl = baseUrl.replace(/\/+$/, "");

  let resposta;
  try {
    resposta = await fetchImpl(`${baseUrl}/api/v1/status`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ErroAmbienteDeTeste(
      `Os testes pedem o servidor de teste em ${baseUrl} (banco "${bancoEsperado}"): suba o \`npm run dev:teste\` e rode de novo.`,
    );
  }

  if (!resposta.ok) {
    throw new ErroAmbienteDeTeste(
      `O servidor de teste em ${baseUrl} respondeu ${resposta.status} em /api/v1/status: suba o \`npm run dev:teste\` e rode de novo.`,
    );
  }

  const bancoDoServidor = resposta.headers?.get?.(CABECALHO_BANCO_DE_TESTE);

  if (!bancoDoServidor) {
    throw new ErroAmbienteDeTeste(
      `O servidor em ${baseUrl} não está em modo de teste (cabeçalho ${CABECALHO_BANCO_DE_TESTE} ausente). Ele pode ser o servidor de desenvolvimento — use uma porta separada e suba com \`npm run dev:teste\`.`,
    );
  }

  if (bancoDoServidor !== bancoEsperado) {
    throw new ErroAmbienteDeTeste(
      `O servidor em ${baseUrl} usa o banco "${bancoDoServidor}", diferente do banco de teste esperado "${bancoEsperado}".`,
    );
  }

  return { url: baseUrl, banco: bancoDoServidor };
}

module.exports = { exigirBancoDeTeste, urlDeTeste, verificarServidorDeTeste };
