const database = require("../infra/database.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

const { VERSAO, AVISO, CLAUSULAS } = require("./termos-texto.js");
async function daEmpresa(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT aceito_em FROM aceites_dos_termos
      WHERE usuario_id = $1 AND empresa_id = $2 AND versao = $3;
    `,
    values: [usuarioId, empresa.id, VERSAO],
  });
  const linha = resultado.rows[0];

  return {
    versao: VERSAO,
    aceito: Boolean(linha),
    aceito_em: linha ? new Date(linha.aceito_em).toISOString() : null,
  };
}

// Registra o aceite da versão publicada. Aceitar de novo não muda a data.
async function aceitar(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);

  await database.query({
    text: `
      INSERT INTO aceites_dos_termos (usuario_id, empresa_id, versao)
      VALUES ($1, $2, $3)
      ON CONFLICT (usuario_id, empresa_id, versao) DO NOTHING;
    `,
    values: [usuarioId, empresa.id, VERSAO],
  });

  return daEmpresa(usuarioId);
}

module.exports = {
  daEmpresa,
  aceitar,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
