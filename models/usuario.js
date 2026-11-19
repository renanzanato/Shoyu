const database = require("../infra/database.js");
const { DOCUMENTOS } = require("./documentos.js");

// Quem usa o Shoyu. Não tem cadastro separado: a primeira vez que a pessoa
// entra (pelo Google ou pelo WhatsApp) a conta é criada, e das outras vezes
// é a mesma. Por enquanto Google e telefone são contas diferentes, mesmo
// sendo a mesma pessoa.

// O que a página pode ver do usuário.
function publico(linha) {
  return {
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    telefone: linha.telefone,
  };
}

// Pelo "sub" do Google. Nome e e-mail são atualizados a cada entrada, como
// estão no Google.
async function entrarComGoogle({ googleId, email, nome }) {
  const resultado = await database.query({
    text: `
      INSERT INTO usuarios (google_id, email, nome)
      VALUES ($1, $2, $3)
      ON CONFLICT (google_id) DO UPDATE
        SET email = EXCLUDED.email, nome = EXCLUDED.nome, atualizado_em = now()
      RETURNING *;
    `,
    values: [googleId, email, nome],
  });

  return publico(resultado.rows[0]);
}

// Pelo telefone confirmado no WhatsApp (E.164).
async function entrarComTelefone(telefone) {
  const resultado = await database.query({
    text: `
      INSERT INTO usuarios (telefone)
      VALUES ($1)
      ON CONFLICT (telefone) DO UPDATE SET atualizado_em = now()
      RETURNING *;
    `,
    values: [telefone],
  });

  return publico(resultado.rows[0]);
}

// A empresa que o usuário acompanha (por enquanto uma só) e o que ele
// marcou no checklist. A empresa é de todos (dados públicos da Receita); a
// escolha e as marcações são de cada usuário.

class ErroMarcadosInvalidos extends Error {}

const LIMITE_DE_MARCACOES = 500;
const LIMITE_DA_DESCRICAO = 500;

// Mesma chave do checklist (models/documentos.js): um documento do catálogo
// ou "outro:<descrição>" para a exigência fora dele.
function chaveValida(chave) {
  if (Object.hasOwn(DOCUMENTOS, chave)) return true;

  const descricao = chave.startsWith("outro:") ? chave.slice(6) : "";

  return descricao.trim() !== "" && descricao.length <= LIMITE_DA_DESCRICAO;
}

function dataValida(texto) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;

  const data = new Date(`${texto}T00:00:00Z`);

  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(texto);
}

function marcacaoValida(marcacao) {
  if (!marcacao || typeof marcacao !== "object" || Array.isArray(marcacao)) {
    return false;
  }

  const campos = Object.keys(marcacao).sort();

  return (
    campos.join(",") === "tem,validade" &&
    typeof marcacao.tem === "boolean" &&
    (marcacao.validade === null || dataValida(marcacao.validade))
  );
}

// { [chave]: { tem, validade } }. Lança ErroMarcadosInvalidos com o motivo.
function validarMarcados(marcados) {
  if (!marcados || typeof marcados !== "object" || Array.isArray(marcados)) {
    throw new ErroMarcadosInvalidos("As marcações precisam ser um objeto.");
  }

  const chaves = Object.keys(marcados);

  if (chaves.length > LIMITE_DE_MARCACOES) {
    throw new ErroMarcadosInvalidos(
      `No máximo ${LIMITE_DE_MARCACOES} documentos marcados.`,
    );
  }

  for (const chave of chaves) {
    if (!chaveValida(chave)) {
      throw new ErroMarcadosInvalidos(`Documento desconhecido: ${chave}.`);
    }

    if (!marcacaoValida(marcados[chave])) {
      throw new ErroMarcadosInvalidos(
        `Marcação inválida em ${chave}: precisa de { tem, validade (AAAA-MM-DD ou null) }.`,
      );
    }
  }

  return marcados;
}

// { empresa (linha da tabela empresas, ou null), marcados }.
async function empresaDoUsuario(usuarioId) {
  const resultado = await database.query({
    text: `
      SELECT usuarios.documentos_marcados, to_jsonb(empresas.*) AS empresa
      FROM usuarios LEFT JOIN empresas ON empresas.id = usuarios.empresa_id
      WHERE usuarios.id = $1;
    `,
    values: [usuarioId],
  });
  const linha = resultado.rows[0];

  if (!linha?.empresa) return { empresa: null, marcados: {} };

  return { empresa: linha.empresa, marcados: linha.documentos_marcados };
}

// Liga o usuário à empresa já cadastrada com esse CNPJ (já validado).
// Trocar de empresa zera as marcações; escolher a mesma mantém. Devolve
// false se a empresa não está cadastrada.
async function escolherEmpresa(usuarioId, cnpjLimpo) {
  const resultado = await database.query({
    text: `
      UPDATE usuarios
      SET
        documentos_marcados = CASE
          WHEN usuarios.empresa_id IS DISTINCT FROM empresas.id THEN '{}'::jsonb
          ELSE usuarios.documentos_marcados
        END,
        empresa_id = empresas.id,
        atualizado_em = now()
      FROM empresas
      WHERE usuarios.id = $1 AND empresas.cnpj = $2
      RETURNING usuarios.id;
    `,
    values: [usuarioId, cnpjLimpo],
  });

  return resultado.rowCount > 0;
}

async function sairDaEmpresa(usuarioId) {
  await database.query({
    text: `
      UPDATE usuarios
      SET empresa_id = NULL, documentos_marcados = '{}'::jsonb, atualizado_em = now()
      WHERE id = $1;
    `,
    values: [usuarioId],
  });
}

// Troca a lista inteira. Devolve as marcações guardadas, ou null se o
// usuário ainda não escolheu empresa.
async function guardarMarcados(usuarioId, marcados) {
  validarMarcados(marcados);

  const resultado = await database.query({
    text: `
      UPDATE usuarios
      SET documentos_marcados = $2::jsonb, atualizado_em = now()
      WHERE id = $1 AND empresa_id IS NOT NULL
      RETURNING documentos_marcados;
    `,
    values: [usuarioId, JSON.stringify(marcados)],
  });

  return resultado.rows[0]?.documentos_marcados ?? null;
}

exports.publico = publico;
exports.ErroMarcadosInvalidos = ErroMarcadosInvalidos;
exports.validarMarcados = validarMarcados;
exports.empresaDoUsuario = empresaDoUsuario;
exports.escolherEmpresa = escolherEmpresa;
exports.sairDaEmpresa = sairDaEmpresa;
exports.guardarMarcados = guardarMarcados;
exports.entrarComGoogle = entrarComGoogle;
exports.entrarComTelefone = entrarComTelefone;
