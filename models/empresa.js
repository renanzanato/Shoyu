const cnpj = require("../infra/cnpj.js");
const database = require("../infra/database.js");
const ramo = require("./ramo.js");

const { ErroCnpjInvalido } = cnpj;

// Pesos do cálculo dos dígitos verificadores, da esquerda para a direita.
// O primeiro dígito usa os 12 primeiros caracteres; o segundo, os 13.
const PESOS_DO_PRIMEIRO_DIGITO = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const PESOS_DO_SEGUNDO_DIGITO = [6, ...PESOS_DO_PRIMEIRO_DIGITO];

// Código que a Receita usa quando a atividade não foi informada.
const CNAE_NAO_INFORMADO = "8888888";

// Só a empresa ATIVA pode licitar. As outras situações: 1 nula, 3 suspensa,
// 4 inapta, 8 baixada.
const SITUACAO_ATIVA = 2;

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
function validarCnpj(valor) {
  if (typeof valor !== "string") {
    throw new ErroCnpjInvalido(valor, "precisa ser um texto");
  }

  const limpo = valor
    .trim()
    .replace(/[.\/-]/g, "")
    .toUpperCase();
  const motivo = motivoDeSerInvalido(limpo);

  if (motivo) throw new ErroCnpjInvalido(valor, motivo);

  return limpo;
}

// A fonte manda o CNAE como número, e o zero da frente se perde.
function codigoDoCnae(codigo) {
  return String(codigo).padStart(7, "0");
}

// Só a empresa ATIVA pode licitar. Decide pelo código da situação, não pelo
// texto.
function estaAtiva(empresa) {
  return empresa.situacaoCadastralId === SITUACAO_ATIVA;
}

// Converte a resposta da Minha Receita (ou da BrasilAPI, que é igual) em uma
// empresa plana, no formato dos outros converters da Shoyu. Todo campo sempre
// existe no resultado: o que a fonte não mandar vira null. podeLicitar é
// false para toda empresa que não está ATIVA.
//
// LGPD: só os campos abaixo saem daqui. O quadro de sócios (qsa), com nomes
// e CPFs de pessoas, o Shoyu não usa e não guarda.
function converter(dados) {
  const cnaePrincipal =
    dados.cnae_fiscal == null ? null : codigoDoCnae(dados.cnae_fiscal);
  const cnaeInformado =
    cnaePrincipal !== null && cnaePrincipal !== CNAE_NAO_INFORMADO;

  const empresa = {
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
    situacaoCadastralId: dados.situacao_cadastral ?? null,
    situacaoCadastralNome: dados.descricao_situacao_cadastral ?? null,
    porteId: dados.codigo_porte ?? null,
    porteNome: dados.porte ?? null,
  };

  return { ...empresa, podeLicitar: estaAtiva(empresa) };
}

// Valida o CNPJ, busca na Receita e devolve a empresa no formato do
// converter. Empresa que não está ativa volta normalmente. Lança os erros de
// validarCnpj e de infra/cnpj.js.
async function consultar(valor) {
  const limpo = validarCnpj(valor);

  return converter(await cnpj.buscarEmpresa(limpo));
}

// Coluna da tabela empresas para cada campo do converter.
const COLUNAS_PUBLICAS = {
  cnpj: "cnpj",
  razaoSocial: "razao_social",
  nomeFantasia: "nome_fantasia",
  cnaePrincipalCodigo: "cnae_principal_codigo",
  cnaePrincipalDescricao: "cnae_principal_descricao",
  cnaesSecundarios: "cnaes_secundarios",
  ufSigla: "uf_sigla",
  municipioNome: "municipio_nome",
  codigoIbge: "codigo_ibge",
  situacaoCadastralId: "situacao_cadastral_id",
  situacaoCadastralNome: "situacao_cadastral_nome",
  porteId: "porte_id",
  porteNome: "porte_nome",
  podeLicitar: "pode_licitar",
};

// Salva a empresa (no formato do converter) sem duplicar pelo CNPJ.
// - Nova: grava os dados públicos e os ramos que os CNAEs dão
//   (ramo.classificarEmpresa).
// - Já cadastrada: atualiza os dados públicos e dados_publicos_em. O que a
//   empresa escolheu (ramos, ufs_de_interesse, palavras_chave) não muda.
//   atualizado_em só muda se algum dado público mudou.
// Devolve { empresa, criada }, com a linha da tabela.
async function salvar(convertida) {
  const campos = Object.keys(COLUNAS_PUBLICAS);
  const colunas = campos.map((campo) => COLUNAS_PUBLICAS[campo]);
  // O jsonb vai como texto JSON: o pg mandaria a lista como array do
  // Postgres.
  const valores = campos.map((campo) =>
    campo === "cnaesSecundarios"
      ? JSON.stringify(convertida[campo] ?? [])
      : convertida[campo],
  );
  const { ramos } = ramo.classificarEmpresa(convertida);

  const publicas = colunas.filter((coluna) => coluna !== "cnpj");
  const antes = publicas.map((coluna) => `empresas.${coluna}`).join(", ");
  const depois = publicas.map((coluna) => `excluded.${coluna}`).join(", ");

  const resultado = await database.query({
    text: `
      INSERT INTO empresas (${colunas.join(", ")}, ramos)
      VALUES (${valores.map((_, i) => `$${i + 1}`).join(", ")}, $${valores.length + 1})
      ON CONFLICT (cnpj) DO UPDATE SET
        ${publicas.map((coluna) => `${coluna} = excluded.${coluna}`).join(", ")},
        dados_publicos_em = now(),
        atualizado_em = CASE
          WHEN (${antes}) IS DISTINCT FROM (${depois}) THEN now()
          ELSE empresas.atualizado_em
        END
      -- xmax = 0 só na linha que acabou de ser inserida.
      RETURNING *, (xmax = 0) AS criada;
    `,
    values: [...valores, ramos],
  });

  const { criada, ...salva } = resultado.rows[0];

  return { empresa: salva, criada };
}

// A linha da tabela empresas com esse CNPJ (já validado), ou null.
async function buscarPorCnpj(cnpjLimpo) {
  const resultado = await database.query({
    text: "SELECT * FROM empresas WHERE cnpj = $1;",
    values: [cnpjLimpo],
  });

  return resultado.rows[0] ?? null;
}

// A empresa como a API mostra: a linha da tabela, com o nome de cada ramo.
function paraResposta(linha) {
  return {
    ...linha,
    ramos: linha.ramos.map((id) => ({ id, nome: ramo.nome(id) ?? id })),
  };
}

// Aviso para a empresa cadastrada que não está ATIVA na Receita, ou null.
function avisoDaSituacao(linha) {
  if (linha.pode_licitar) return null;

  const situacao = linha.situacao_cadastral_nome ?? "sem situação informada";

  return `A empresa está ${situacao} na Receita Federal e não pode participar de licitações.`;
}

exports.paraResposta = paraResposta;
exports.avisoDaSituacao = avisoDaSituacao;
exports.salvar = salvar;
exports.buscarPorCnpj = buscarPorCnpj;
exports.validarCnpj = validarCnpj;
exports.converter = converter;
exports.estaAtiva = estaAtiva;
exports.consultar = consultar;
exports.ErroCnpjInvalido = ErroCnpjInvalido;
exports.ErroCnpjNaoEncontrado = cnpj.ErroCnpjNaoEncontrado;
exports.ErroLimiteDeUso = cnpj.ErroLimiteDeUso;
exports.ErroFonteIndisponivel = cnpj.ErroFonteIndisponivel;
