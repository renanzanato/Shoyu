const crypto = require("crypto");
const database = require("infra/database.js");

function gerar() {
  return "shoyu_mcp_" + crypto.randomBytes(32).toString("hex");
}
function hashDaChave(chave) {
  return crypto.createHash("sha256").update(String(chave)).digest("hex");
}
async function criar({ empresaId, usuarioId, nome }) {
  const chave = gerar();
  const resultado = await database.query({
    text: `INSERT INTO chaves_mcp (empresa_id, usuario_id, nome, prefixo, hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, nome, prefixo, criada_em`,
    values: [
      empresaId,
      usuarioId,
      nome || "Chave MCP",
      chave.slice(0, 18),
      hashDaChave(chave),
    ],
  });
  return { ...resultado.rows[0], chave };
}
async function listar(empresaId) {
  const resultado = await database.query({
    text: `SELECT id, nome, prefixo, criada_em, revogada_em, ultimo_uso_em FROM chaves_mcp WHERE empresa_id = $1 ORDER BY criada_em DESC`,
    values: [empresaId],
  });
  return resultado.rows;
}
async function revogar({ empresaId, id }) {
  const resultado = await database.query({
    text: `UPDATE chaves_mcp SET revogada_em = now() WHERE id = $1 AND empresa_id = $2 AND revogada_em IS NULL RETURNING id`,
    values: [id, empresaId],
  });
  return resultado.rows[0] || null;
}
async function autenticar(chave) {
  if (!chave || !String(chave).startsWith("shoyu_mcp_")) return null;
  const resultado = await database.query({
    text: `UPDATE chaves_mcp SET ultimo_uso_em = now() WHERE hash = $1 AND revogada_em IS NULL RETURNING id, empresa_id, usuario_id`,
    values: [hashDaChave(chave)],
  });
  return resultado.rows[0] || null;
}
module.exports = { criar, listar, revogar, autenticar };
