// Consulta de CNPJ. A Minha Receita é a fonte principal e a BrasilAPI, que
// repassa a consulta para ela e devolve o mesmo JSON, é a reserva. Por que
// essas duas, e o que cada campo traz: docs/fonte-de-cnpj.md.
const FONTES = [
  { nome: "Minha Receita", url: "https://minhareceita.org/" },
  { nome: "BrasilAPI", url: "https://brasilapi.com.br/api/cnpj/v1/" },
];

// A BrasilAPI desiste da Minha Receita em 5 s. Com folga para a rede, 10 s
// por chamada basta; depois disso a próxima fonte é tentada.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 10_000;

// Pesos do cálculo dos dígitos verificadores, da esquerda para a direita.
// O primeiro dígito usa os 12 primeiros caracteres; o segundo, os 13.
const PESOS_DO_PRIMEIRO_DIGITO = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_DO_SEGUNDO_DIGITO = [6, ...PESOS_DO_PRIMEIRO_DIGITO];

// Código que a Receita usa quando a atividade não foi informada.
const CNAE_NAO_INFORMADO = "8888888";

// Só a empresa ATIVA pode licitar. As outras situações: 1 nula, 3 suspensa,
// 4 inapta, 8 baixada.
const SITUACAO_ATIVA = 2;

class ErroCnpjInvalido extends Error {
  constructor(cnpj, motivo) {
    super(`CNPJ ${cnpj} inválido: ${motivo}.`);

    this.name = "ErroCnpjInvalido";
    this.cnpj = cnpj;
  }
}

class ErroCnpjNaoEncontrado extends Error {
  constructor(cnpj) {
    super(`CNPJ ${cnpj} não encontrado na Receita Federal.`);

    this.name = "ErroCnpjNaoEncontrado";
    this.cnpj = cnpj;
  }
}

// As fontes recusaram por excesso de consultas. Quem chama deve esperar
// segundosParaTentarDeNovo (null quando a fonte não disse quanto).
class ErroLimiteDeUso extends Error {
  constructor(segundosParaTentarDeNovo) {
    const quando =
      segundosParaTentarDeNovo === null
        ? "mais tarde"
        : `em ${segundosParaTentarDeNovo} segundos`;

    super(`Limite de consultas de CNPJ estourado. Tente de novo ${quando}.`);

    this.name = "ErroLimiteDeUso";
    this.segundosParaTentarDeNovo = segundosParaTentarDeNovo;
  }
}

// No CNPJ alfanumérico cada caractere vale o código ASCII menos 48: os
// números valem eles mesmos, e de A (17) a Z (42).
function digitoVerificador(caracteres, pesos) {
  const soma = pesos.reduce(
    (total, peso, i) => total + (caracteres.charCodeAt(i) - 48) * peso,
    0,
  );
  const resto = soma % 11;

  return resto < 2 ? 0 : 11 - resto;
}

function motivoDeSerInvalido(limpo) {
  if (!/^[A-Z0-9]*$/.test(limpo)) {
    return "só pode ter letras, números e a pontuação . / -";
  }

  if (limpo.length !== 14) return "precisa ter 14 caracteres";
  if (!/\d{2}$/.test(limpo))
    return "os 2 últimos caracteres precisam ser números";
  if (/^(.)\1*$/.test(limpo)) return "não pode ter todos os caracteres iguais";

  const primeiro = digitoVerificador(limpo, PESOS_DO_PRIMEIRO_DIGITO);
  const segundo = digitoVerificador(limpo, PESOS_DO_SEGUNDO_DIGITO);

  if (limpo.slice(12) !== `${primeiro}${segundo}`) {
    return "os dígitos verificadores não conferem";
  }

  return null;
}

// Aceita o CNPJ com ou sem pontuação, inclusive o alfanumérico (letras nos 12
// primeiros caracteres), e confere os dígitos verificadores. Devolve só os 14
// caracteres, em maiúsculas, ou lança ErroCnpjInvalido dizendo o motivo.
function validarCnpj(cnpj) {
  if (typeof cnpj !== "string") {
    throw new ErroCnpjInvalido(cnpj, "precisa ser um texto");
  }

  const limpo = cnpj
    .trim()
    .replace(/[.\/-]/g, "")
    .toUpperCase();
  const motivo = motivoDeSerInvalido(limpo);

  if (motivo) throw new ErroCnpjInvalido(cnpj, motivo);

  return limpo;
}

function segundosDoRetryAfter(resposta) {
  const valor = resposta.headers?.get("retry-after");
  const segundos = Number(valor);

  return valor && Number.isInteger(segundos) ? segundos : null;
}

// A fonte manda o CNAE como número, e o zero da frente se perde.
function codigoDoCnae(codigo) {
  return String(codigo).padStart(7, "0");
}

// Converte a resposta da Minha Receita (ou da BrasilAPI, que é igual) em uma
// empresa plana, no formato dos outros converters da Shoyu. Todo campo sempre
// existe no resultado: o que a fonte não mandar vira null. podeLicitar é
// false para toda empresa que não está ATIVA.
function converter(dados) {
  const cnaePrincipal =
    dados.cnae_fiscal == null ? null : codigoDoCnae(dados.cnae_fiscal);
  const cnaeInformado =
    cnaePrincipal !== null && cnaePrincipal !== CNAE_NAO_INFORMADO;
  const situacaoCadastralId = dados.situacao_cadastral ?? null;

  return {
    cnpj: dados.cnpj ?? null,
    razaoSocial: dados.razao_social ?? null,
    nomeFantasia: dados.nome_fantasia || null,
    cnaePrincipalCodigo: cnaeInformado ? cnaePrincipal : null,
    cnaePrincipalDescricao: cnaeInformado
      ? (dados.cnae_fiscal_descricao ?? null)
      : null,
    cnaesSecundarios: (dados.cnaes_secundarios ?? []).map((cnae) => ({
      codigo: codigoDoCnae(cnae.codigo),
      descricao: cnae.descricao ?? null,
    })),
    ufSigla: dados.uf ?? null,
    municipioNome: dados.municipio ?? null,
    codigoIbge:
      dados.codigo_municipio_ibge == null
        ? null
        : String(dados.codigo_municipio_ibge),
    situacaoCadastralId,
    situacaoCadastralNome: dados.descricao_situacao_cadastral ?? null,
    porteId: dados.codigo_porte ?? null,
    porteNome: dados.porte ?? null,
    podeLicitar: situacaoCadastralId === SITUACAO_ATIVA,
  };
}

// Pergunta a uma fonte. Devolve { dados } quando ela achou a empresa, ou
// { falha } quando vale tentar a próxima fonte. CNPJ inválido ou inexistente
// lança na hora: a base das duas fontes é a mesma, a outra diria o mesmo.
async function consultar(fonte, cnpj) {
  let resposta;

  try {
    resposta = await fetch(`${fonte.url}${cnpj}`, {
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (erro) {
    return { falha: `${fonte.nome} não respondeu (${erro.message})` };
  }

  if (resposta.ok) return { dados: await resposta.json() };
  if (resposta.status === 400) {
    throw new ErroCnpjInvalido(cnpj, "a Receita Federal não aceitou");
  }

  if (resposta.status === 404) throw new ErroCnpjNaoEncontrado(cnpj);

  return {
    falha: `${fonte.nome} respondeu ${resposta.status}`,
    status: resposta.status,
    segundosParaTentarDeNovo:
      resposta.status === 429 ? segundosDoRetryAfter(resposta) : null,
  };
}

// Busca a empresa pelo CNPJ, com ou sem pontuação, e devolve no formato do
// converter. Empresa que não está ativa volta normalmente, com podeLicitar
// false. Lança ErroCnpjInvalido,
// ErroCnpjNaoEncontrado, ErroLimiteDeUso, ou um Error com `status` quando
// as duas fontes estão fora do ar.
async function buscarEmpresa(cnpj) {
  const limpo = validarCnpj(cnpj);

  const falhas = [];

  for (const fonte of FONTES) {
    const resultado = await consultar(fonte, limpo);

    if (resultado.dados) return converter(resultado.dados);

    falhas.push(resultado);
  }

  // Se alguma fonte recusou por limite, esperar resolve; é isso que quem
  // chama precisa saber, mesmo que a outra estivesse fora do ar.
  const limite = falhas.find((falha) => falha.status === 429);

  if (limite) throw new ErroLimiteDeUso(limite.segundosParaTentarDeNovo);

  const erro = new Error(
    `Consulta de CNPJ indisponível: ${falhas.map((falha) => falha.falha).join(", ")}.`,
  );

  erro.status = falhas.at(-1).status;

  throw erro;
}

exports.buscarEmpresa = buscarEmpresa;
exports.validarCnpj = validarCnpj;
exports.converter = converter;
exports.ErroCnpjInvalido = ErroCnpjInvalido;
exports.ErroCnpjNaoEncontrado = ErroCnpjNaoEncontrado;
exports.ErroLimiteDeUso = ErroLimiteDeUso;
