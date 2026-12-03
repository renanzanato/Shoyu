const database = require("../infra/database.js");
const { lerValor } = require("./apresentacao.js");
const edital = require("./edital.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const { ehMeEpp } = require("./prontidao.js");

// O rascunho da Proposta (issue #57): um por Usuário e edital, com os itens
// cotados (preço unitário e marca) e os dados da empresa que saem no papel.
// A página de proposta abre com ele e guarda o que se edita; item sem preço
// fica fora da Proposta impressa.
//
// As validações ficam aqui, para quem mais montar a Proposta (a conversa)
// reaproveitar: o item existe no edital, o preço é número positivo, item
// exclusivo ou com cota de ME/EPP só para ME/EPP, e o prazo está aberto.
//
// É do Usuário, para a empresa que ele acompanha: sai quando ele troca de
// empresa ou deixa de acompanhar (models/empresa-do-usuario.js).

const TAMANHO_MAXIMO = 300;

// Tipos de benefício do item no PNCP: 1 = exclusivo para ME/EPP,
// 3 = cota reservada para ME/EPP.
const SO_PARA_ME_EPP = new Set([1, 3]);

const DADOS = {
  endereco: "endereco",
  email: "email",
  telefone: "telefone",
  representante: "representante_nome",
  cpf: "representante_cpf",
  banco: "dados_bancarios",
};

class ErroNoRascunho extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroNoRascunho";
  }
}

class ErroEditalNaoEncontrado extends Error {
  constructor() {
    super("Edital não encontrado.");
    this.name = "ErroEditalNaoEncontrado";
  }
}

const NAO_DEU_PARA_LER = "Não deu para ler a proposta. Tente de novo.";

function ehObjeto(valor) {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

// O texto sem espaço nas pontas; vazio vira null.
function textoLimpo(valor, nome) {
  if (valor === undefined || valor === null) return null;

  if (typeof valor !== "string" && typeof valor !== "number") {
    throw new ErroNoRascunho(NAO_DEU_PARA_LER);
  }

  const limpo = String(valor).trim();

  if (limpo.length > TAMANHO_MAXIMO) {
    throw new ErroNoRascunho(`Confira ${nome}: está longo demais.`);
  }

  return limpo || null;
}

// O preço chega como número ou como a pessoa digitou ("R$ 1.234,50").
// Em branco, o item não está cotado (null).
function precoDoItem(valor, numero) {
  if (valor === undefined || valor === null || valor === "") return null;

  const preco =
    typeof valor === "number"
      ? valor
      : typeof valor === "string"
        ? lerValor(valor)
        : null;

  if (preco === null || !Number.isFinite(preco) || preco <= 0) {
    throw new ErroNoRascunho(
      `Confira o preço do item ${numero}: ele precisa ser um valor maior que zero.`,
    );
  }

  return preco;
}

function prazoVencido(encontrado) {
  return (
    edital.situacaoDoPrazo({
      dataEncerramentoProposta: encontrado.data_encerramento_proposta,
    }) === "encerrado"
  );
}

// Confere o que veio contra o edital e a empresa, e devolve as colunas.
function validar(dados, { encontrado, empresa }) {
  if (!ehObjeto(dados)) throw new ErroNoRascunho(NAO_DEU_PARA_LER);

  const itensVindos = dados.itens ?? [];
  const dadosVindos = dados.dados ?? {};

  if (!Array.isArray(itensVindos) || !ehObjeto(dadosVindos)) {
    throw new ErroNoRascunho(NAO_DEU_PARA_LER);
  }

  if (prazoVencido(encontrado)) {
    throw new ErroNoRascunho(
      "O prazo de propostas deste edital já venceu: não dá mais para mudar a proposta.",
    );
  }

  const doEdital = new Map(
    (encontrado.itens ?? []).map((item) => [item.numero_item, item]),
  );
  const vistos = new Set();
  const itens = [];

  for (const vindo of itensVindos) {
    if (!ehObjeto(vindo)) throw new ErroNoRascunho(NAO_DEU_PARA_LER);

    const numero = vindo.numero_item;
    const item = doEdital.get(numero);

    if (!item) {
      throw new ErroNoRascunho(`O item ${numero} não existe neste edital.`);
    }

    if (vistos.has(numero)) {
      throw new ErroNoRascunho(`O item ${numero} veio duas vezes.`);
    }
    vistos.add(numero);

    const preco = precoDoItem(vindo.preco, numero);
    const marca = textoLimpo(vindo.marca, `a marca do item ${numero}`);

    if (
      preco !== null &&
      SO_PARA_ME_EPP.has(item.tipo_beneficio) &&
      !ehMeEpp(empresa)
    ) {
      throw new ErroNoRascunho(
        `O item ${numero} é só para ME e EPP, e a sua empresa não é: ele não pode ser cotado.`,
      );
    }

    if (preco !== null || marca !== null) {
      itens.push({ numero_item: numero, preco, marca });
    }
  }

  itens.sort((a, b) => a.numero_item - b.numero_item);

  const colunas = { itens: JSON.stringify(itens) };

  for (const [campo, coluna] of Object.entries(DADOS)) {
    colunas[coluna] = textoLimpo(dadosVindos[campo], `o campo ${campo}`);
  }

  return colunas;
}

function paraResposta(linha) {
  if (!linha) return null;

  return {
    itens: linha.itens,
    dados: Object.fromEntries(
      Object.entries(DADOS).map(([campo, coluna]) => [campo, linha[coluna]]),
    ),
  };
}

async function editalExistente(editalId) {
  const encontrado = await edital.buscarPorId(editalId);

  if (encontrado === null) throw new ErroEditalNaoEncontrado();

  return encontrado;
}

// O rascunho do Usuário para o edital, ou null. Lança
// ErroSemEmpresaAcompanhada.
async function consultar(usuarioId, editalId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT * FROM rascunhos_da_proposta
      WHERE usuario_id = $1 AND edital_id = $2 AND empresa_id = $3;
    `,
    values: [usuarioId, editalId, empresa.id],
  });

  return paraResposta(resultado.rows[0]);
}

// Guarda o rascunho inteiro: o que não vem fica em branco. Lança
// ErroNoRascunho (com o motivo), ErroEditalNaoEncontrado ou
// ErroSemEmpresaAcompanhada.
async function guardar(usuarioId, editalId, dados) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const encontrado = await editalExistente(editalId);
  const colunas = validar(dados, { encontrado, empresa });
  const nomes = Object.keys(colunas);
  const resultado = await database.query({
    text: `
      INSERT INTO rascunhos_da_proposta
        (usuario_id, edital_id, empresa_id, ${nomes.join(", ")})
      VALUES ($1, $2, $3, ${nomes.map((_, indice) => `$${indice + 4}`).join(", ")})
      ON CONFLICT (usuario_id, edital_id) DO UPDATE SET
        empresa_id = EXCLUDED.empresa_id,
        ${nomes.map((nome) => `${nome} = EXCLUDED.${nome}`).join(", ")},
        atualizado_em = now()
      RETURNING *;
    `,
    values: [usuarioId, editalId, empresa.id, ...Object.values(colunas)],
  });

  return paraResposta(resultado.rows[0]);
}

module.exports = {
  consultar,
  guardar,
  ErroNoRascunho,
  ErroEditalNaoEncontrado,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
