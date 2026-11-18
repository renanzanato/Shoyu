// Consulta de CNPJ: só a chamada às fontes, sem regra de negócio (essa fica
// em models/empresa.js). A Minha Receita é a fonte principal e a BrasilAPI, que
// repassa a consulta para ela e devolve o mesmo JSON, é a reserva. Por que
// essas duas, e o que cada campo traz: docs/fonte-de-cnpj.md.
const FONTES = [
  { nome: "Minha Receita", url: "https://minhareceita.org/" },
  { nome: "BrasilAPI", url: "https://brasilapi.com.br/api/cnpj/v1/" },
];

// A BrasilAPI desiste da Minha Receita em 5 s. Com folga para a rede, 10 s
// por chamada basta; depois disso a próxima fonte é tentada.
const TEMPO_MAXIMO_DA_CHAMADA_MS = 10_000;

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

// As duas fontes estão fora do ar. `status` é o da última resposta, ou null
// se nenhuma respondeu.
class ErroFonteIndisponivel extends Error {
  constructor(falhas) {
    super(
      `Consulta de CNPJ indisponível: ${falhas.map((falha) => falha.falha).join(", ")}.`,
    );

    this.name = "ErroFonteIndisponivel";
    this.status = falhas.at(-1).status ?? null;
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

function segundosDoRetryAfter(resposta) {
  const valor = resposta.headers?.get("retry-after");
  const segundos = Number(valor);

  return valor && Number.isInteger(segundos) ? segundos : null;
}

// Pergunta a uma fonte. Devolve { dados } quando ela achou a empresa, ou
// { falha } quando vale tentar a próxima fonte. CNPJ inválido ou inexistente
// lança na hora: a base das duas fontes é a mesma, a outra diria o mesmo.
async function consultar(fonte, cnpj) {
  let resposta;

  try {
    resposta = await fetch(`${fonte.url}${encodeURIComponent(cnpj)}`, {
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

// Busca a empresa na Receita e devolve a resposta da fonte como veio, sem
// converter nem decidir nada: as regras (validar o CNPJ, o formato da Shoyu,
// se a empresa está ativa) ficam em models/empresa.js. O CNPJ deve chegar
// validado, com os 14 caracteres sem pontuação.
// Lança ErroCnpjInvalido (a fonte recusou), ErroCnpjNaoEncontrado,
// ErroLimiteDeUso ou ErroFonteIndisponivel.
async function buscarEmpresa(cnpj) {
  const falhas = [];

  for (const fonte of FONTES) {
    const resultado = await consultar(fonte, cnpj);

    if (resultado.dados) return resultado.dados;

    falhas.push(resultado);
  }

  // Se alguma fonte recusou por limite, esperar resolve; é isso que quem
  // chama precisa saber, mesmo que a outra estivesse fora do ar.
  const limite = falhas.find((falha) => falha.status === 429);

  if (limite) throw new ErroLimiteDeUso(limite.segundosParaTentarDeNovo);

  throw new ErroFonteIndisponivel(falhas);
}

exports.buscarEmpresa = buscarEmpresa;
exports.ErroCnpjInvalido = ErroCnpjInvalido;
exports.ErroCnpjNaoEncontrado = ErroCnpjNaoEncontrado;
exports.ErroLimiteDeUso = ErroLimiteDeUso;
exports.ErroFonteIndisponivel = ErroFonteIndisponivel;
