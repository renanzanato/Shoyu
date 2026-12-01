const database = require("../infra/database.js");
const { cifrar, decifrar, ErroDoCofre } = require("../infra/cofre.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

// A credencial do Compras.gov.br que o Usuário entrega para o Shoyu entrar
// na plataforma como a empresa (issue #69, ADR 0003). Dois tipos:
// - govbr: o gov.br do próprio Usuário (o padrão). Abre o gov.br inteiro.
// - colaborador: um CPF que a empresa cadastrou como colaborador do CNPJ no
//   Compras.gov.br, que só abre as licitações (a opção mais segura).
// Nunca o CPF de alguém da equipe do Shoyu.
//
// O segundo fator não fica aqui: o código do gov.br só sai do app oficial.
// O Shoyu entra uma vez com a aprovação no celular e o navegador dele vira
// dispositivo confiável (a sessão, numa próxima entrega).
//
// O CPF e a senha só existem cifrados (infra/cofre.js). Para fora, só o CPF
// mascarado, calculado na hora, nunca guardado.

const TIPOS = ["govbr", "colaborador"];

// Folga sobre as senhas do gov.br; o limite só barra lixo no cofre.
const TAMANHO_MAXIMO_DA_SENHA = 200;

class ErroDeCredencial extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDeCredencial";
  }
}

function soDigitos(texto) {
  return String(texto ?? "").replace(/\D/g, "");
}

function digitoDoCpf(base) {
  const soma = [...base].reduce(
    (total, digito, indice) =>
      total + Number(digito) * (base.length + 1 - indice),
    0,
  );
  const resto = (soma * 10) % 11;

  return resto === 10 ? 0 : resto;
}

function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;

  const primeiro = digitoDoCpf(cpf.slice(0, 9));
  const segundo = digitoDoCpf(cpf.slice(0, 10));

  return cpf.endsWith(`${primeiro}${segundo}`);
}

// Só o miolo, como o gov.br mostra: ***.982.247-**.
function mascarar(cpf) {
  return `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
}

// O dado autenticado da cifra: a credencial só abre na linha dela.
function contexto(usuarioId, empresaId) {
  return `credencial:${usuarioId}:${empresaId}`;
}

async function empresaAtual(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);

  return empresa.id;
}

function paraResposta(linha) {
  if (!linha) return null;

  const { cpf } = decifrar(
    linha.cifrada,
    contexto(linha.usuario_id, linha.empresa_id),
  );

  return {
    tipo: linha.tipo,
    cpf: mascarar(cpf),
    guardada_em: linha.guardada_em,
    aviso_aceito_em: linha.aviso_aceito_em,
  };
}

function validar({ tipo, cpf, senha, avisoAceito }) {
  if (!TIPOS.includes(tipo)) {
    throw new ErroDeCredencial(
      "Escolha o tipo de acesso: o seu gov.br ou um CPF colaborador.",
    );
  }

  if (!cpfValido(soDigitos(cpf))) {
    throw new ErroDeCredencial("Confira o CPF: ele não é válido.");
  }

  if (typeof senha !== "string" || senha.length === 0) {
    throw new ErroDeCredencial("Informe a senha do gov.br.");
  }

  if (senha.length > TAMANHO_MAXIMO_DA_SENHA) {
    throw new ErroDeCredencial("Confira a senha: ela está longa demais.");
  }

  if (avisoAceito !== true) {
    throw new ErroDeCredencial(
      "Leia e aceite o aviso de acesso antes de guardar a credencial.",
    );
  }
}

// A credencial que o Usuário guardou para a empresa que ele acompanha, ou
// null.
async function situacao(usuarioId) {
  const empresaId = await empresaAtual(usuarioId);
  const resultado = await database.query({
    text: "SELECT * FROM credenciais WHERE usuario_id = $1 AND empresa_id = $2;",
    values: [usuarioId, empresaId],
  });

  return paraResposta(resultado.rows[0]);
}

// Guarda (ou troca) a credencial. Só com o aviso de acesso aceito.
async function guardar(usuarioId, { tipo, cpf, senha, avisoAceito }) {
  validar({ tipo, cpf, senha, avisoAceito });
  const empresaId = await empresaAtual(usuarioId);
  const cifrada = cifrar(
    { cpf: soDigitos(cpf), senha },
    contexto(usuarioId, empresaId),
  );

  const resultado = await database.query({
    text: `
      INSERT INTO credenciais
        (usuario_id, empresa_id, tipo, cifrada, aviso_aceito_em)
      VALUES ($1, $2, $3, $4, now())
      ON CONFLICT (usuario_id, empresa_id) DO UPDATE SET
        tipo = EXCLUDED.tipo,
        cifrada = EXCLUDED.cifrada,
        aviso_aceito_em = EXCLUDED.aviso_aceito_em,
        guardada_em = now()
      RETURNING *;
    `,
    values: [usuarioId, empresaId, tipo, cifrada],
  });

  return paraResposta(resultado.rows[0]);
}

// Revoga: o cofre esquece a credencial na hora. Não precisa abrir o cofre:
// apaga mesmo com a chave trocada. Quando existir a sessão na plataforma,
// ela também acaba aqui. Trocar de empresa também apaga
// (models/empresa-do-usuario.js).
async function apagar(usuarioId) {
  const empresaId = await empresaAtual(usuarioId);
  await database.query({
    text: "DELETE FROM credenciais WHERE usuario_id = $1 AND empresa_id = $2;",
    values: [usuarioId, empresaId],
  });
}

module.exports = {
  situacao,
  guardar,
  apagar,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
  ErroDeCredencial,
  ErroDoCofre,
};
