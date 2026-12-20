const crypto = require("node:crypto");
const database = require("infra/database.js");

// OAuth 2.1 do MCP: o ChatGPT só conecta com OAuth (PKCE), enquanto
// Claude, Gemini e Codex seguem com a chave Bearer de models/chave-mcp.js.
// Cliente público, sem segredo: a prova é o verificador PKCE S256.
// Códigos e tokens nunca são guardados em claro, só o hash sha256.
const ESCOPO = "mcp:read";
const VALIDADE_DO_CODIGO_MS = 10 * 60 * 1000;
const VALIDADE_DO_ACESSO_S = 60 * 60;
const VALIDADE_DA_RENOVACAO_S = 30 * 24 * 60 * 60;

function hashDe(valor) {
  return crypto.createHash("sha256").update(valor).digest("hex");
}

function segredoNovo(prefixo) {
  return prefixo + crypto.randomBytes(32).toString("base64url");
}

function verificadorConfere(verificador, desafio) {
  if (!verificador || !desafio) return false;
  const calculado = crypto
    .createHash("sha256")
    .update(verificador)
    .digest("base64url");
  const a = Buffer.from(calculado);
  const b = Buffer.from(desafio);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function enderecoDeRetornoValido(endereco) {
  try {
    const url = new URL(endereco);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return (
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function origemDaRequisicao(request) {
  const host = request.headers?.host;
  if (!host || /[\s/@]/.test(host)) return null;
  const protocolo = request.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  const seguro = protocolo
    ? protocolo === "https"
    : !host.startsWith("localhost");
  return (seguro ? "https://" : "http://") + host;
}

function metadadosDoServidor(origem) {
  return {
    issuer: origem,
    authorization_endpoint: origem + "/api/v1/oauth/autorizar",
    token_endpoint: origem + "/api/v1/oauth/token",
    registration_endpoint: origem + "/api/v1/oauth/registrar",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [ESCOPO],
  };
}

function metadadosDoRecurso(origem) {
  return {
    resource: origem + "/api/v1/mcp",
    authorization_servers: [origem],
    scopes_supported: [ESCOPO],
    bearer_methods_supported: ["header"],
  };
}

async function registrarCliente({ nome, enderecosDeRetorno }) {
  const id = segredoNovo("shoyu_cliente_");
  await database.query({
    text: `INSERT INTO clientes_oauth_mcp (id, nome, enderecos_de_retorno)
           VALUES ($1, $2, $3::jsonb)`,
    values: [id, nome, JSON.stringify(enderecosDeRetorno)],
  });
  return { id, nome, enderecosDeRetorno };
}

async function consultarCliente(id) {
  if (!id) return null;
  const resultado = await database.query({
    text: "SELECT id, nome, enderecos_de_retorno FROM clientes_oauth_mcp WHERE id = $1",
    values: [id],
  });
  const cliente = resultado.rows[0];
  if (!cliente) return null;
  return {
    id: cliente.id,
    nome: cliente.nome,
    enderecosDeRetorno: cliente.enderecos_de_retorno,
  };
}

async function criarCodigo({
  clienteId,
  usuarioId,
  empresaId,
  enderecoDeRetorno,
  desafio,
}) {
  const codigo = segredoNovo("shoyu_codigo_");
  await database.query({
    text: `INSERT INTO codigos_oauth_mcp
             (hash, cliente_id, usuario_id, empresa_id, endereco_de_retorno, desafio, escopo, expira_em)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    values: [
      hashDe(codigo),
      clienteId,
      usuarioId,
      empresaId,
      enderecoDeRetorno,
      desafio,
      ESCOPO,
      new Date(Date.now() + VALIDADE_DO_CODIGO_MS),
    ],
  });
  return codigo;
}

async function emitirTokens({ clienteId, usuarioId, empresaId }) {
  const acesso = segredoNovo("shoyu_oauth_");
  const renovacao = segredoNovo("shoyu_renova_");
  const agora = Date.now();
  for (const [token, tipo, validade] of [
    [acesso, "acesso", VALIDADE_DO_ACESSO_S],
    [renovacao, "renovacao", VALIDADE_DA_RENOVACAO_S],
  ]) {
    await database.query({
      text: `INSERT INTO tokens_oauth_mcp
               (hash, tipo, cliente_id, usuario_id, empresa_id, escopo, expira_em)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      values: [
        hashDe(token),
        tipo,
        clienteId,
        usuarioId,
        empresaId,
        ESCOPO,
        new Date(agora + validade * 1000),
      ],
    });
  }
  return {
    access_token: acesso,
    token_type: "Bearer",
    expires_in: VALIDADE_DO_ACESSO_S,
    refresh_token: renovacao,
    scope: ESCOPO,
  };
}

async function trocarCodigo({
  codigo,
  clienteId,
  enderecoDeRetorno,
  verificador,
}) {
  if (!codigo) return null;
  const resultado = await database.query({
    text: `UPDATE codigos_oauth_mcp SET usado_em = now()
           WHERE hash = $1 AND usado_em IS NULL AND expira_em > now()
           RETURNING cliente_id, usuario_id, empresa_id, endereco_de_retorno, desafio`,
    values: [hashDe(codigo)],
  });
  const linha = resultado.rows[0];
  if (!linha) return null;
  if (linha.cliente_id !== clienteId) return null;
  if (linha.endereco_de_retorno !== enderecoDeRetorno) return null;
  if (!verificadorConfere(verificador, linha.desafio)) return null;
  return emitirTokens({
    clienteId: linha.cliente_id,
    usuarioId: linha.usuario_id,
    empresaId: linha.empresa_id,
  });
}

async function renovar({ tokenDeRenovacao, clienteId }) {
  if (!tokenDeRenovacao) return null;
  const resultado = await database.query({
    text: `UPDATE tokens_oauth_mcp SET revogado_em = now()
           WHERE hash = $1 AND tipo = $2 AND cliente_id = $3
             AND revogado_em IS NULL AND expira_em > now()
           RETURNING cliente_id, usuario_id, empresa_id`,
    values: [hashDe(tokenDeRenovacao), "renovacao", clienteId],
  });
  const linha = resultado.rows[0];
  if (!linha) return null;
  return emitirTokens({
    clienteId: linha.cliente_id,
    usuarioId: linha.usuario_id,
    empresaId: linha.empresa_id,
  });
}

async function autenticar(token) {
  if (!token || !token.startsWith("shoyu_oauth_")) return null;
  const resultado = await database.query({
    text: `UPDATE tokens_oauth_mcp SET ultimo_uso_em = now()
           WHERE hash = $1 AND tipo = $2
             AND revogado_em IS NULL AND expira_em > now()
           RETURNING cliente_id, usuario_id, empresa_id`,
    values: [hashDe(token), "acesso"],
  });
  const linha = resultado.rows[0];
  if (!linha) return null;
  return {
    cliente_id: linha.cliente_id,
    usuario_id: linha.usuario_id,
    empresa_id: linha.empresa_id,
  };
}

exports.ESCOPO = ESCOPO;
exports.verificadorConfere = verificadorConfere;
exports.enderecoDeRetornoValido = enderecoDeRetornoValido;
exports.origemDaRequisicao = origemDaRequisicao;
exports.metadadosDoServidor = metadadosDoServidor;
exports.metadadosDoRecurso = metadadosDoRecurso;
exports.registrarCliente = registrarCliente;
exports.consultarCliente = consultarCliente;
exports.criarCodigo = criarCodigo;
exports.trocarCodigo = trocarCodigo;
exports.renovar = renovar;
exports.autenticar = autenticar;
