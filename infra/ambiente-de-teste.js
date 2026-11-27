const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");

const PORTA_DE_DESENVOLVIMENTO = 3000;
const PORTA_PADRAO_DE_TESTE = 3001;
const CABECALHO_BANCO_DE_TESTE = "X-Shoyu-Banco-De-Teste";
const BANCO_ADMINISTRATIVO = "postgres";
const BANCOS_PROTEGIDOS_PADRAO = [
  "shoyu",
  "postgres",
  "template0",
  "template1",
];
const IDENTIFICADOR_POSTGRES = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

class ErroAmbienteDeTeste extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroAmbienteDeTeste";
  }
}

class ErroBancoDeDesenvolvimentoProtegido extends ErroAmbienteDeTeste {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroBancoDeDesenvolvimentoProtegido";
  }
}

function valorNaoVazio(valor) {
  if (valor === undefined || valor === null) return null;
  const texto = String(valor);
  return texto.trim() === "" ? null : texto;
}

function lerEnvDesenvolvimento(opcoes = {}) {
  if (opcoes.envDev !== undefined) {
    return { ...opcoes.envDev };
  }

  const caminho = path.join(process.cwd(), ".env.development");
  if (!fs.existsSync(caminho)) return {};

  return parseEnv(fs.readFileSync(caminho, "utf8"));
}

function parsearUrlDoBanco(valor, origem = "DATABASE_URL") {
  const texto = valorNaoVazio(valor);
  if (!texto) return null;

  let url;
  try {
    url = new URL(texto);
  } catch {
    throw new ErroAmbienteDeTeste(`${origem} inválida.`);
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new ErroAmbienteDeTeste(
      `${origem} precisa usar o protocolo postgres:// ou postgresql://.`,
    );
  }

  const banco = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  return { url, banco: banco || null };
}

function parsearUrlDoBancoSeguro(valor) {
  try {
    return parsearUrlDoBanco(valor);
  } catch {
    return null;
  }
}

function lerCampoDaUrl(parsedUrl, campo) {
  const bruto = parsedUrl?.url?.[campo];
  if (!bruto) return null;
  return campo === "username" || campo === "password"
    ? decodeURIComponent(bruto)
    : bruto;
}

function bancosProtegidos(envDev = {}) {
  const protegidos = new Set(
    BANCOS_PROTEGIDOS_PADRAO.map((nome) => nome.toLowerCase()),
  );

  const dbDev = valorNaoVazio(envDev.POSTGRES_DB);
  if (dbDev) protegidos.add(dbDev.toLowerCase());

  const urlDev = parsearUrlDoBancoSeguro(envDev.DATABASE_URL);
  if (urlDev?.banco) protegidos.add(urlDev.banco.toLowerCase());

  return protegidos;
}

function validarNomeDoBancoDeTeste(nome, opcoes = {}) {
  if (typeof nome !== "string" || nome.trim() === "") {
    throw new ErroAmbienteDeTeste("Nome do banco de teste não informado.");
  }

  if (!IDENTIFICADOR_POSTGRES.test(nome) || nome.length > 63) {
    throw new ErroAmbienteDeTeste(
      `Nome de banco de teste inválido: "${nome}". Use apenas letras, números e "_" (até 63 caracteres).`,
    );
  }

  const protegidos =
    opcoes.bancosProtegidos || bancosProtegidos(lerEnvDesenvolvimento(opcoes));

  if (protegidos.has(nome.toLowerCase())) {
    throw new ErroBancoDeDesenvolvimentoProtegido(
      `Operação bloqueada: "${nome}" é um banco protegido (desenvolvimento ou sistema), não um banco de testes.`,
    );
  }

  if (!/test/i.test(nome)) {
    throw new ErroBancoDeDesenvolvimentoProtegido(
      `Operação bloqueada: o banco "${nome}" não se identifica como banco de testes (o nome precisa conter "teste" ou "test").`,
    );
  }

  return nome;
}

function validarBancoDaUrl(valor, origem, opcoes) {
  const parsed = parsearUrlDoBanco(valor, origem);
  if (!parsed) return null;

  if (!parsed.banco) {
    throw new ErroAmbienteDeTeste(
      `${origem} de teste precisa informar o nome do banco.`,
    );
  }

  validarNomeDoBancoDeTeste(parsed.banco, opcoes);
  return parsed;
}

function validarNumeroDaPorta(portaBruta) {
  if (!/^\d+$/.test(portaBruta)) {
    throw new ErroAmbienteDeTeste(`Porta de teste inválida: "${portaBruta}".`);
  }

  const numero = Number(portaBruta);
  if (!Number.isInteger(numero) || numero < 1 || numero > 65535) {
    throw new ErroAmbienteDeTeste(
      `Porta de teste fora do intervalo (1..65535): "${portaBruta}".`,
    );
  }

  return numero;
}

function resolverPortaEUrl(env) {
  const urlInformada =
    valorNaoVazio(env.URL_DE_TESTE) || valorNaoVazio(env.PLAYWRIGHT_BASE_URL);

  let urlNormalizada = null;
  let portaDaUrl = null;

  if (urlInformada) {
    let urlObj;
    try {
      urlObj = new URL(urlInformada);
    } catch {
      throw new ErroAmbienteDeTeste(
        `URL de teste inválida: "${urlInformada}".`,
      );
    }

    if (urlObj.protocol !== "http:" && urlObj.protocol !== "https:") {
      throw new ErroAmbienteDeTeste(
        `URL de teste precisa usar http:// ou https:// (recebido "${urlInformada}").`,
      );
    }

    const caminhoLimpo = urlObj.pathname.replace(/\/+$/, "");
    urlNormalizada = `${urlObj.origin}${caminhoLimpo}${urlObj.search}`;
    portaDaUrl = urlObj.port ? validarNumeroDaPorta(urlObj.port) : null;
  }

  const portaDoShell = valorNaoVazio(env.PORT);
  const portaFallbackSegura =
    portaDoShell && portaDoShell !== String(PORTA_DE_DESENVOLVIMENTO)
      ? portaDoShell
      : null;

  const portaBruta = valorNaoVazio(env.PORTA_DE_TESTE) || portaFallbackSegura;
  const portaExplicitada = portaBruta ? validarNumeroDaPorta(portaBruta) : null;

  if (
    portaExplicitada !== null &&
    portaDaUrl !== null &&
    portaExplicitada !== portaDaUrl
  ) {
    throw new ErroAmbienteDeTeste(
      `Conflito entre a porta de teste (${portaExplicitada}) e a URL de teste (${urlNormalizada}).`,
    );
  }

  const portaDeTeste = portaExplicitada ?? portaDaUrl ?? PORTA_PADRAO_DE_TESTE;

  return {
    portaDeTeste,
    urlDeTeste: urlNormalizada || `http://localhost:${portaDeTeste}`,
  };
}

function construirDatabaseUrl({ urlBase, host, port, user, password, banco }) {
  const url = new URL(
    urlBase ? urlBase.href : "postgres://localhost:5432/shoyu_teste",
  );
  url.protocol = "postgres:";
  url.username = user;
  url.password = password;
  url.hostname = host;
  url.port = String(port);
  url.pathname = `/${banco}`;
  return url.toString();
}

function resolverBancoDeTeste(env, envDev, protegidos) {
  const parsedDevUrl = parsearUrlDoBancoSeguro(envDev.DATABASE_URL);
  const bancoDeDesenvolvimento =
    valorNaoVazio(envDev.POSTGRES_DB) || parsedDevUrl?.banco || "shoyu";

  const parsedEnvUrl = validarBancoDaUrl(env.DATABASE_URL, "DATABASE_URL", {
    bancosProtegidos: protegidos,
  });

  const dbTesteExplicito = valorNaoVazio(env.POSTGRES_DB_TESTE);
  const dbExplicito = valorNaoVazio(env.POSTGRES_DB);

  if (
    !dbTesteExplicito &&
    dbExplicito &&
    parsedEnvUrl?.banco &&
    dbExplicito !== parsedEnvUrl.banco
  ) {
    validarNomeDoBancoDeTeste(dbExplicito, { bancosProtegidos: protegidos });
    throw new ErroAmbienteDeTeste(
      `Conflito entre POSTGRES_DB ("${dbExplicito}") e DATABASE_URL ("${parsedEnvUrl.banco}").`,
    );
  }

  const bancoDeTeste =
    dbTesteExplicito ||
    dbExplicito ||
    parsedEnvUrl?.banco ||
    `${bancoDeDesenvolvimento}_teste`;

  validarNomeDoBancoDeTeste(bancoDeTeste, { bancosProtegidos: protegidos });

  return {
    bancoDeDesenvolvimento,
    bancoDeTeste,
    parsedEnvUrl,
    parsedDevUrl,
  };
}

function resolverCredenciaisDoBanco({
  env,
  envDev,
  parsedEnvUrl,
  parsedDevUrl,
  bancoDeTeste,
}) {
  const postgresHost =
    valorNaoVazio(env.POSTGRES_HOST) ||
    lerCampoDaUrl(parsedEnvUrl, "hostname") ||
    valorNaoVazio(envDev.POSTGRES_HOST) ||
    lerCampoDaUrl(parsedDevUrl, "hostname") ||
    "localhost";

  const postgresPort =
    valorNaoVazio(env.POSTGRES_PORT) ||
    lerCampoDaUrl(parsedEnvUrl, "port") ||
    valorNaoVazio(envDev.POSTGRES_PORT) ||
    lerCampoDaUrl(parsedDevUrl, "port") ||
    "5432";

  const postgresUser =
    valorNaoVazio(env.POSTGRES_USER) ||
    lerCampoDaUrl(parsedEnvUrl, "username") ||
    valorNaoVazio(envDev.POSTGRES_USER) ||
    lerCampoDaUrl(parsedDevUrl, "username") ||
    "shoyu";

  const postgresPassword =
    valorNaoVazio(env.POSTGRES_PASSWORD) ||
    lerCampoDaUrl(parsedEnvUrl, "password") ||
    valorNaoVazio(envDev.POSTGRES_PASSWORD) ||
    lerCampoDaUrl(parsedDevUrl, "password") ||
    "troque_esta_senha";

  const databaseUrl = construirDatabaseUrl({
    urlBase: parsedEnvUrl?.url || parsedDevUrl?.url,
    host: postgresHost,
    port: postgresPort,
    user: postgresUser,
    password: postgresPassword,
    banco: bancoDeTeste,
  });

  return {
    postgresHost,
    postgresPort: String(postgresPort),
    postgresUser,
    postgresPassword,
    databaseUrl,
  };
}

function construirEnvDoServidor(env, envTeste, { portaDeTeste, urlDeTeste }) {
  return {
    ...env,
    ...envTeste,
    PORT: String(portaDeTeste),
    SHOYU_URL: urlDeTeste,
    TRANSPARENCIA_API_KEY: "",
    INFOSIMPLES_TOKEN: "",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    WHATSAPP_NUMERO: "",
    WHATSAPP_APP_SECRET: "",
    WHATSAPP_VERIFY_TOKEN: "",
    WHATSAPP_TOKEN: "",
    WHATSAPP_PHONE_NUMBER_ID: "",
    SHOYU_PNCP_SOB_DEMANDA: "",
    IA_PROVEDOR: valorNaoVazio(env.IA_PROVEDOR) || "anthropic",
    IA_MODELO: valorNaoVazio(env.IA_MODELO) || "modelo-de-teste",
    ANTHROPIC_API_KEY:
      valorNaoVazio(env.ANTHROPIC_API_KEY) || "chave-falsa-de-teste",
    GEMINI_API_KEY: valorNaoVazio(env.GEMINI_API_KEY) || "",
  };
}

function resolverAmbienteDeTeste(opcoes = {}) {
  const env = opcoes.env ?? process.env;
  const envDev = lerEnvDesenvolvimento(opcoes);
  const protegidos = bancosProtegidos(envDev);

  const bancoInfo = resolverBancoDeTeste(env, envDev, protegidos);
  const credenciais = resolverCredenciaisDoBanco({
    env,
    envDev,
    ...bancoInfo,
  });
  const { portaDeTeste, urlDeTeste: urlResolvida } = resolverPortaEUrl(env);
  const distDir =
    valorNaoVazio(env.NEXT_DIST_DIR) || `.next-teste-${portaDeTeste}`;

  const envTeste = {
    POSTGRES_HOST: credenciais.postgresHost,
    POSTGRES_PORT: credenciais.postgresPort,
    POSTGRES_USER: credenciais.postgresUser,
    POSTGRES_PASSWORD: credenciais.postgresPassword,
    POSTGRES_DB: bancoInfo.bancoDeTeste,
    DATABASE_URL: credenciais.databaseUrl,
    PORTA_DE_TESTE: String(portaDeTeste),
    URL_DE_TESTE: urlResolvida,
    PLAYWRIGHT_BASE_URL: urlResolvida,
    NEXT_DIST_DIR: distDir,
    SHOYU_MODO_DE_TESTE: "1",
  };

  return {
    bancoDeDesenvolvimento: bancoInfo.bancoDeDesenvolvimento,
    bancoDeTeste: bancoInfo.bancoDeTeste,
    portaDeTeste,
    urlDeTeste: urlResolvida,
    distDir,
    databaseUrl: credenciais.databaseUrl,
    bancosProtegidos: protegidos,
    env: envTeste,
    envDoServidor: construirEnvDoServidor(env, envTeste, {
      portaDeTeste,
      urlDeTeste: urlResolvida,
    }),
  };
}

function aplicarAmbienteDeTeste(opcoes = {}) {
  const destino = opcoes.destino ?? process.env;
  const ambiente = resolverAmbienteDeTeste(opcoes);

  Object.assign(destino, ambiente.env);
  return ambiente;
}

function exigirBancoDeTeste(opcoes = {}) {
  const env = opcoes.env ?? process.env;
  const banco = validarNomeDoBancoDeTeste(env.POSTGRES_DB, opcoes);
  const parsedUrl = validarBancoDaUrl(env.DATABASE_URL, "DATABASE_URL", opcoes);

  if (parsedUrl && parsedUrl.banco !== banco) {
    throw new ErroAmbienteDeTeste(
      `Divergência entre POSTGRES_DB ("${banco}") e DATABASE_URL ("${parsedUrl.banco}").`,
    );
  }

  return banco;
}

function urlDeTeste(opcoes = {}) {
  return resolverAmbienteDeTeste(opcoes).urlDeTeste;
}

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
    throw new ErroBancoDeDesenvolvimentoProtegido(
      `O servidor em ${baseUrl} não está em modo de teste (cabeçalho ${CABECALHO_BANCO_DE_TESTE} ausente). Ele pode ser o servidor de desenvolvimento — use uma porta separada e suba com \`npm run dev:teste\`.`,
    );
  }

  if (bancoDoServidor !== bancoEsperado) {
    throw new ErroBancoDeDesenvolvimentoProtegido(
      `O servidor em ${baseUrl} usa o banco "${bancoDoServidor}", diferente do banco de teste esperado "${bancoEsperado}".`,
    );
  }

  return { url: baseUrl, banco: bancoDoServidor };
}

module.exports = {
  BANCO_ADMINISTRATIVO,
  CABECALHO_BANCO_DE_TESTE,
  ErroAmbienteDeTeste,
  ErroBancoDeDesenvolvimentoProtegido,
  IDENTIFICADOR_POSTGRES,
  PORTA_DE_DESENVOLVIMENTO,
  PORTA_PADRAO_DE_TESTE,
  aplicarAmbienteDeTeste,
  bancosProtegidos,
  exigirBancoDeTeste,
  lerEnvDesenvolvimento,
  resolverAmbienteDeTeste,
  urlDeTeste,
  validarNomeDoBancoDeTeste,
  verificarServidorDeTeste,
};
