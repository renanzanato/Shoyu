const database = require("../infra/database.js");
const { cpfValido, soDigitos } = require("./cpf.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

// As Configurações da Empresa (issue #53): o endereço, o representante
// legal e os dados bancários que se repetem em toda Proposta. São do
// Usuário para a empresa que ele acompanha: outro Usuário com o mesmo CNPJ
// não vê. Saem quando ele troca de empresa ou deixa de acompanhar: o CPF do
// representante e a conta são dados pessoais, e o painel só alcança a
// empresa atual (models/empresa-do-usuario.js, CODING_STANDARDS.md).
//
// Tudo é opcional: o que fica em branco sai em branco na Proposta, para a
// pessoa preencher lá. O que vem preenchido é conferido.

const TAMANHO_MAXIMO = 200;

class ErroNasConfiguracoes extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroNasConfiguracoes";
  }
}

// O texto sem espaço nas pontas; vazio vira null.
function textoLimpo(valor, nome) {
  if (valor === undefined || valor === null) return null;

  const limpo = String(valor).trim();

  if (limpo.length > TAMANHO_MAXIMO) {
    throw new ErroNasConfiguracoes(`Confira ${nome}: está longo demais.`);
  }

  return limpo || null;
}

// O CEP e o CPF chegam com ou sem pontuação e ficam só com os números. Sem
// número nenhum ("abc"), volta como veio, para a conferência recusar.
function soNumeros(valor, nome) {
  const preenchido = textoLimpo(valor, nome);

  return preenchido === null ? null : soDigitos(preenchido) || preenchido;
}

// Cada grupo vem como objeto, ou não vem. Outra coisa (texto, lista) não
// pode virar "tudo em branco" e apagar o que está guardado.
function grupo(dados, nome) {
  const valor = dados[nome];

  if (valor === undefined || valor === null) return {};

  if (typeof valor !== "object" || Array.isArray(valor)) {
    throw new ErroNasConfiguracoes(
      "Não deu para ler as configurações. Tente de novo.",
    );
  }

  return valor;
}

function validar(dados) {
  if (typeof dados !== "object" || dados === null || Array.isArray(dados)) {
    throw new ErroNasConfiguracoes(
      "Não deu para ler as configurações. Tente de novo.",
    );
  }

  const endereco = grupo(dados, "endereco");
  const representante = grupo(dados, "representante");
  const banco = grupo(dados, "banco");

  const cep = soNumeros(endereco.cep, "o CEP");

  if (cep !== null && !/^\d{8}$/.test(cep)) {
    throw new ErroNasConfiguracoes("Confira o CEP: ele tem 8 números.");
  }

  const cpf = soNumeros(representante.cpf, "o CPF");

  if (cpf !== null && !cpfValido(cpf)) {
    throw new ErroNasConfiguracoes(
      "Confira o CPF do representante: ele não é válido.",
    );
  }

  const codigo = textoLimpo(banco.banco, "o banco");
  const agencia = textoLimpo(banco.agencia, "a agência");
  const conta = textoLimpo(banco.conta, "a conta");

  if (codigo !== null && !/^\d{3}$/.test(codigo)) {
    throw new ErroNasConfiguracoes(
      "Confira o código do banco: são 3 números (o do Banco do Brasil é 001).",
    );
  }

  if (agencia !== null && !/^\d{1,5}(-[\dX])?$/i.test(agencia)) {
    throw new ErroNasConfiguracoes(
      "Confira a agência: só números, com o dígito depois do traço, se houver.",
    );
  }

  if (conta !== null && !/^\d{1,13}(-[\dX])?$/i.test(conta)) {
    throw new ErroNasConfiguracoes(
      "Confira a conta: só números, com o dígito depois do traço, se houver.",
    );
  }

  const bancarios = [codigo, agencia, conta];

  if (bancarios.some((valor) => valor !== null) && bancarios.includes(null)) {
    throw new ErroNasConfiguracoes(
      "Preencha o banco, a agência e a conta juntos.",
    );
  }

  return {
    logradouro: textoLimpo(endereco.logradouro, "o endereço"),
    numero: textoLimpo(endereco.numero, "o número"),
    complemento: textoLimpo(endereco.complemento, "o complemento"),
    bairro: textoLimpo(endereco.bairro, "o bairro"),
    cep,
    representante_nome: textoLimpo(
      representante.nome,
      "o nome do representante",
    ),
    representante_cpf: cpf,
    banco: codigo,
    agencia,
    conta,
  };
}

function paraResposta(linha) {
  if (!linha) return null;

  return {
    endereco: {
      logradouro: linha.logradouro,
      numero: linha.numero,
      complemento: linha.complemento,
      bairro: linha.bairro,
      cep: linha.cep,
    },
    representante: {
      nome: linha.representante_nome,
      cpf: linha.representante_cpf,
    },
    banco: { banco: linha.banco, agencia: linha.agencia, conta: linha.conta },
  };
}

// As configurações da empresa acompanhada, ou null se nada foi guardado.
// Lança ErroSemEmpresaAcompanhada.
async function consultar(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT * FROM configuracoes_da_empresa
      WHERE usuario_id = $1 AND empresa_id = $2;
    `,
    values: [usuarioId, empresa.id],
  });

  return paraResposta(resultado.rows[0]);
}

// Guarda tudo de uma vez: o que não vem fica em branco. Lança
// ErroNasConfiguracoes (com o motivo) ou ErroSemEmpresaAcompanhada.
async function guardar(usuarioId, dados) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const campos = validar(dados);
  const nomes = Object.keys(campos);
  const resultado = await database.query({
    text: `
      INSERT INTO configuracoes_da_empresa
        (usuario_id, empresa_id, ${nomes.join(", ")})
      VALUES ($1, $2, ${nomes.map((_, indice) => `$${indice + 3}`).join(", ")})
      ON CONFLICT (usuario_id, empresa_id) DO UPDATE SET
        ${nomes.map((nome) => `${nome} = EXCLUDED.${nome}`).join(", ")},
        atualizada_em = now()
      RETURNING *;
    `,
    values: [usuarioId, empresa.id, ...Object.values(campos)],
  });

  return paraResposta(resultado.rows[0]);
}

module.exports = {
  consultar,
  guardar,
  ErroNasConfiguracoes,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
