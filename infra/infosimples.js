// Certidões da empresa pela Infosimples, que consulta os sites oficiais
// (Receita/PGFN, Caixa e TST) por nós. Só a chamada e a conversão para um
// formato comum; quando consultar e o que guardar fica em models/certidoes.js.
//
// O token vem de INFOSIMPLES_TOKEN. Cada consulta custa (ver
// docs/certidoes-automaticas.md); nunca chame isto direto do navegador.
const URL_DA_API = "https://api.infosimples.com/api/v2/consultas/";

// Quanto a Infosimples pode esperar o site oficial (mínimo 15, máximo 600).
const TEMPO_DA_CONSULTA_S = 120;

// O nosso cliente espera um pouco mais que isso: senão desiste antes da
// resposta 605 (passou do tempo), que não é cobrada.
const TEMPO_MAXIMO_DA_CHAMADA_MS = (TEMPO_DA_CONSULTA_S + 15) * 1000;

class ErroInfosimplesNaoConfigurada extends Error {
  constructor() {
    super("Consulta de certidões não configurada: defina INFOSIMPLES_TOKEN.");
    this.name = "ErroInfosimplesNaoConfigurada";
  }
}

// A API não respondeu, respondeu com erro HTTP ou fora do formato.
class ErroInfosimplesIndisponivel extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroInfosimplesIndisponivel";
  }
}

function configurada() {
  return Boolean(process.env.INFOSIMPLES_TOKEN);
}

// "09/05/2027" vira "2027-05-09"; o resto vira null.
function data(texto) {
  const partes = String(texto ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);

  return partes ? `${partes[3]}-${partes[2]}-${partes[1]}` : null;
}

function semAcento(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

const COM_EFEITO_DE_NEGATIVA = /efeitos? de negativa/;

// Cada certidão: o serviço da Infosimples, os parâmetros e como ler a
// resposta. `ler` devolve { regular, tipo, validade, emissao, codigo };
// tipo é "negativa", "positiva_com_efeito_de_negativa" (vale para licitar)
// ou "positiva".
const CERTIDOES = {
  certidao_federal: {
    servico: "receita-federal/pgfn",
    // A própria Infosimples recomenda: falha menos e a certidão vale igual.
    parametros: { preferencia_emissao: "2via" },
    ler(dados) {
      const tipo = semAcento(dados.tipo);
      const comEfeito = COM_EFEITO_DE_NEGATIVA.test(tipo);
      const negativa = dados.conseguiu_emitir_certidao_negativa === true;

      return {
        regular: negativa || comEfeito,
        tipo: comEfeito
          ? "positiva_com_efeito_de_negativa"
          : negativa
            ? "negativa"
            : "positiva",
        validade:
          data(dados.validade_prorrogada) ??
          data(dados.validade_data) ??
          data(dados.validade),
        emissao: data(dados.emissao_data),
        codigo: dados.certidao_codigo || null,
      };
    },
  },
  certidao_fgts: {
    servico: "caixa/regularidade",
    parametros: { preferencia_emissao: "2via" },
    ler(dados) {
      const regular = semAcento(dados.situacao) === "regular";

      return {
        regular,
        tipo: regular ? "negativa" : "positiva",
        validade: data(dados.validade_fim_data),
        emissao: data(dados.validade_inicio_data),
        codigo: dados.crf || null,
      };
    },
  },
  certidao_trabalhista: {
    servico: "tribunal/tst/cndt",
    parametros: {},
    ler(dados) {
      const comEfeito = COM_EFEITO_DE_NEGATIVA.test(
        semAcento(`${dados.mensagem} ${dados.certidao}`),
      );
      const negativa = dados.conseguiu_emitir_certidao_negativa === true;

      return {
        regular: negativa || comEfeito,
        tipo: comEfeito
          ? "positiva_com_efeito_de_negativa"
          : negativa
            ? "negativa"
            : "positiva",
        validade: data(dados.validade_data) ?? data(dados.validade),
        emissao: data(dados.emissao_data),
        codigo: dados.certidao || null,
      };
    },
  },
};

const DOCUMENTOS_AUTOMATICOS = Object.keys(CERTIDOES);

async function chamar(servico, parametros) {
  let resposta;

  try {
    resposta = await fetch(`${URL_DA_API}${servico}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        token: process.env.INFOSIMPLES_TOKEN,
        timeout: String(TEMPO_DA_CONSULTA_S),
        ...parametros,
      }).toString(),
      signal: AbortSignal.timeout(TEMPO_MAXIMO_DA_CHAMADA_MS),
    });
  } catch (erro) {
    throw new ErroInfosimplesIndisponivel(
      `A Infosimples não respondeu (${erro.message}).`,
    );
  }

  if (!resposta.ok) {
    throw new ErroInfosimplesIndisponivel(
      `A Infosimples respondeu ${resposta.status}.`,
    );
  }

  const corpo = await resposta.json().catch(() => null);

  if (!corpo || typeof corpo.code !== "number") {
    throw new ErroInfosimplesIndisponivel(
      "A Infosimples respondeu fora do formato.",
    );
  }

  return corpo;
}

// Consulta a certidão (`documento`: uma de DOCUMENTOS_AUTOMATICOS) do CNPJ.
// Devolve { documento, code, regular, tipo, validade, emissao, codigo,
// comprovante, preco }. code é o da Infosimples: 200 traz a certidão; os
// outros (ver docs/certidoes-automaticas.md) vêm com os campos da certidão
// em null. preco é o que foi cobrado, ou null. comprovante é o link do PDF,
// que a Infosimples guarda por só 7 dias. Lança ErroInfosimplesNaoConfigurada
// e ErroInfosimplesIndisponivel.
async function consultarCertidao(documento, cnpj) {
  const certidao = CERTIDOES[documento];

  if (!certidao) {
    throw new Error(`"${documento}" não é uma certidão automática.`);
  }

  if (!configurada()) throw new ErroInfosimplesNaoConfigurada();

  const corpo = await chamar(certidao.servico, {
    cnpj,
    ...certidao.parametros,
  });
  const preco = Number(corpo.header?.price);
  const dados = corpo.code === 200 ? corpo.data?.[0] : null;

  const vazia = {
    regular: null,
    tipo: null,
    validade: null,
    emissao: null,
    codigo: null,
  };

  return {
    documento,
    code: corpo.code,
    ...(dados ? certidao.ler(dados) : vazia),
    comprovante: dados
      ? dados.site_receipt || corpo.site_receipts?.[0] || null
      : null,
    preco: Number.isFinite(preco) ? preco : null,
  };
}

exports.DOCUMENTOS_AUTOMATICOS = DOCUMENTOS_AUTOMATICOS;
exports.configurada = configurada;
exports.consultarCertidao = consultarCertidao;
exports.ErroInfosimplesNaoConfigurada = ErroInfosimplesNaoConfigurada;
exports.ErroInfosimplesIndisponivel = ErroInfosimplesIndisponivel;
