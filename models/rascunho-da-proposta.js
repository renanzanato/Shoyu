const { isDeepStrictEqual } = require("node:util");
const database = require("../infra/database.js");
const { lerValor } = require("./apresentacao.js");
const { declaracoes } = require("./declaracoes.js");
const edital = require("./edital.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");
const { ehMeEpp } = require("./prontidao.js");

// O rascunho da Proposta (issue #57): um por Usuário e edital, com os itens
// cotados (preço unitário, marca e o Piso, issue #89) e os dados da empresa que saem no papel.
// A página de proposta abre com ele e guarda o que se edita; item sem preço
// fica fora da Proposta impressa.
//
// As validações ficam aqui, para quem mais montar a Proposta (a conversa)
// reaproveitar: o item existe no edital, o preço é número positivo, item
// exclusivo ou com cota de ME/EPP só para ME/EPP, e o prazo está aberto.
//
// É do Usuário, para a empresa que ele acompanha: sai quando ele troca de
// empresa ou deixa de acompanhar (models/empresa-do-usuario.js).
//
// A Aprovação (issue #88) é o "aprovo" do Usuário a uma versão: os itens,
// os dados da empresa (com a razão social e o CNPJ), as declarações e a
// versão do edital no PNCP (data_atualizacao_global). Fica guardada a versão aprovada; a resposta
// compara com a atual e diz o que mudou. Mudança desfeita volta a valer.

const TAMANHO_MAXIMO = 300;

// Tipos de benefício do item no PNCP: 1 = exclusivo para ME/EPP,
// 3 = cota reservada para ME/EPP.
const SO_PARA_ME_EPP = new Set([1, 3]);

// Cada dado da empresa: a coluna e como a mudança aparece para a pessoa,
// na ordem em que sai.
const DADOS = {
  endereco: { coluna: "endereco", nome: "o endereço" },
  email: { coluna: "email", nome: "o e-mail" },
  telefone: { coluna: "telefone", nome: "o telefone" },
  representante: {
    coluna: "representante_nome",
    nome: "o representante legal",
  },
  cpf: { coluna: "representante_cpf", nome: "o CPF do representante" },
  banco: { coluna: "dados_bancarios", nome: "os dados bancários" },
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

// Um valor em reais do item (o preço ou o Piso), como número ou como a
// pessoa digitou ("R$ 1.234,50"). Em branco, null: sem preço, o item não
// está cotado; sem Piso, não tem lance automático.
function valorDoItem(valor, nome) {
  if (valor === undefined || valor === null || valor === "") return null;

  const preco =
    typeof valor === "number"
      ? valor
      : typeof valor === "string"
        ? lerValor(valor)
        : null;

  if (preco === null || !Number.isFinite(preco) || preco <= 0) {
    throw new ErroNoRascunho(
      `Confira ${nome}: ele precisa ser um valor maior que zero.`,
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

    const preco = valorDoItem(vindo.preco, `o preço do item ${numero}`);
    const marca = textoLimpo(vindo.marca, `a marca do item ${numero}`);
    const piso = valorDoItem(vindo.piso, `o Piso do item ${numero}`);

    // O Piso é o menor preço que a empresa aceita: não passa do preço.
    if (piso !== null && preco !== null && piso > preco) {
      throw new ErroNoRascunho(
        `O Piso do item ${numero} é maior que o preço: ele pode ser no máximo o preço.`,
      );
    }

    if (
      preco !== null &&
      SO_PARA_ME_EPP.has(item.tipo_beneficio) &&
      !ehMeEpp(empresa)
    ) {
      throw new ErroNoRascunho(
        `O item ${numero} é só para ME e EPP, e a sua empresa não é: ele não pode ser cotado.`,
      );
    }

    if (preco !== null || marca !== null || piso !== null) {
      itens.push({ numero_item: numero, preco, marca, piso });
    }
  }

  itens.sort((a, b) => a.numero_item - b.numero_item);

  const colunas = { itens };

  for (const [campo, { coluna }] of Object.entries(DADOS)) {
    colunas[coluna] = textoLimpo(dadosVindos[campo], `o campo ${campo}`);
  }

  return colunas;
}

// A versão da Proposta que o "aprovo" cobre. `linha` tem os itens e as
// colunas dos dados (do banco ou de validar); `editalAtualizadoEm`, a
// data_atualizacao_global do edital.
function versao(linha, { editalAtualizadoEm, empresa }) {
  return {
    itens: linha.itens,
    dados: Object.fromEntries(
      Object.entries(DADOS).map(([campo, { coluna }]) => [
        campo,
        linha[coluna],
      ]),
    ),
    empresa: { cnpj: empresa.cnpj, razao_social: empresa.razao_social },
    declaracoes: declaracoes({ me_epp: ehMeEpp(empresa) }),
    edital: emIso(editalAtualizadoEm),
  };
}

function emIso(data) {
  return data ? new Date(data).toISOString() : null;
}

// O jsonb reordena as chaves: compara o conteúdo, não o texto.
function mesmo(a, b) {
  return isDeepStrictEqual(a ?? null, b ?? null);
}

// O que mudou da versão aprovada para a atual, como a pessoa lê.
function mudancas(aprovada, atual) {
  const lista = [];
  const porNumero = (itens) =>
    new Map(itens.map((item) => [item.numero_item, item]));
  const antes = porNumero(aprovada.itens);
  const agora = porNumero(atual.itens);
  const numeros = [...new Set([...antes.keys(), ...agora.keys()])].sort(
    (a, b) => a - b,
  );

  for (const numero of numeros) {
    if (!mesmo(antes.get(numero)?.preco, agora.get(numero)?.preco)) {
      lista.push(`o preço do item ${numero}`);
    }
    if (!mesmo(antes.get(numero)?.marca, agora.get(numero)?.marca)) {
      lista.push(`a marca do item ${numero}`);
    }
    if (!mesmo(antes.get(numero)?.piso, agora.get(numero)?.piso)) {
      lista.push(`o Piso do item ${numero}`);
    }
  }

  for (const [campo, { nome }] of Object.entries(DADOS)) {
    if (!mesmo(aprovada.dados[campo], atual.dados[campo])) lista.push(nome);
  }

  if (!mesmo(aprovada.empresa, atual.empresa)) {
    lista.push("a razão social ou o CNPJ da empresa");
  }

  if (!mesmo(aprovada.declaracoes, atual.declaracoes)) {
    lista.push("as declarações");
  }

  if (!mesmo(aprovada.edital, atual.edital)) {
    lista.push("o edital, que mudou no PNCP");
  }

  return lista;
}

// O que a página diz de cada estado do envio (issue #90).
const MENSAGENS_DO_ENVIO = {
  enviando: "O Shoyu está enviando a Proposta no Compras.gov.br agora.",
  enviada: "O Shoyu enviou a Proposta no Compras.gov.br.",
  falhou:
    "O envio parou no meio. O Shoyu não repete no escuro: confira a Proposta no Compras.gov.br.",
};

function envioParaResposta(linha) {
  if (!linha.envio_estado) return null;

  return {
    estado: linha.envio_estado,
    mensagem: MENSAGENS_DO_ENVIO[linha.envio_estado],
    // A plataforma tem uma versão anterior à última Aprovação (a nova não
    // saiu: a sessão já tinha aberto, issue #91).
    desatualizada:
      linha.envio_estado === "enviada" &&
      !mesmo(linha.envio_versao, linha.aprovacao),
    enviado_em: linha.enviado_em
      ? new Date(linha.enviado_em).toISOString()
      : null,
    comprovante: linha.envio_comprovante,
  };
}

// `linha` vem com a data_atualizacao_global do edital junto.
function paraResposta(linha, empresa) {
  if (!linha) return null;

  const atual = versao(linha, {
    editalAtualizadoEm: linha.data_atualizacao_global,
    empresa,
  });
  const mudou = linha.aprovacao ? mudancas(linha.aprovacao, atual) : null;

  return {
    // Rascunho guardado antes do Piso (issue #89) não tem a chave.
    itens: linha.itens.map((item) => ({ ...item, piso: item.piso ?? null })),
    dados: atual.dados,
    aprovacao: linha.aprovacao
      ? {
          aprovada: mudou.length === 0,
          aprovado_em: new Date(linha.aprovado_em).toISOString(),
          mudancas: mudou,
        }
      : null,
    envio: envioParaResposta(linha),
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
      SELECT rascunhos_da_proposta.*, editais.data_atualizacao_global
      FROM rascunhos_da_proposta
      JOIN editais ON editais.id = rascunhos_da_proposta.edital_id
      WHERE usuario_id = $1 AND edital_id = $2 AND empresa_id = $3;
    `,
    values: [usuarioId, editalId, empresa.id],
  });

  return paraResposta(resultado.rows[0], empresa);
}

// Grava as colunas do rascunho (e, no "aprovo", a versão aprovada) e
// devolve a resposta, com a data_atualizacao_global do edital junto.
async function gravar(usuarioId, editalId, empresa, colunas) {
  const nomes = Object.keys(colunas);
  const valores = nomes.map((nome) =>
    nome === "itens" || nome === "aprovacao"
      ? JSON.stringify(colunas[nome])
      : colunas[nome],
  );
  const resultado = await database.query({
    text: `
      WITH guardado AS (
        INSERT INTO rascunhos_da_proposta
          (usuario_id, edital_id, empresa_id, ${nomes.join(", ")})
        VALUES ($1, $2, $3, ${nomes.map((_, indice) => `$${indice + 4}`).join(", ")})
        ON CONFLICT (usuario_id, edital_id) DO UPDATE SET
          empresa_id = EXCLUDED.empresa_id,
          ${nomes.map((nome) => `${nome} = EXCLUDED.${nome}`).join(", ")},
          atualizado_em = now()
        RETURNING *
      )
      SELECT guardado.*, editais.data_atualizacao_global
      FROM guardado
      JOIN editais ON editais.id = guardado.edital_id;
    `,
    values: [usuarioId, editalId, empresa.id, ...valores],
  });

  return paraResposta(resultado.rows[0], empresa);
}

// A empresa, o edital e as colunas do que veio, já conferidas.
async function validado(usuarioId, editalId, dados) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const encontrado = await editalExistente(editalId);

  return {
    empresa,
    encontrado,
    colunas: validar(dados, { encontrado, empresa }),
  };
}

// Guarda o rascunho inteiro: o que não vem fica em branco. Lança
// ErroNoRascunho (com o motivo), ErroEditalNaoEncontrado ou
// ErroSemEmpresaAcompanhada.
async function guardar(usuarioId, editalId, dados) {
  const { empresa, colunas } = await validado(usuarioId, editalId, dados);

  return gravar(usuarioId, editalId, empresa, colunas);
}

// O "aprovo": guarda o rascunho que veio e aprova essa versão, de uma vez
// (aprova o que a pessoa vê, não o que estava guardado). Precisa de pelo
// menos um item com preço. `versao_do_edital`, quando vem, é a
// data_atualizacao_global com que a página abriu: se o edital mudou no PNCP
// depois, a pessoa não viu a versão que aprovaria, e o "aprovo" é recusado.
// Lança os mesmos erros de guardar.
async function aprovar(usuarioId, editalId, dados) {
  const { empresa, encontrado, colunas } = await validado(
    usuarioId,
    editalId,
    dados,
  );

  if (
    ehObjeto(dados) &&
    "versao_do_edital" in dados &&
    emIso(dados.versao_do_edital) !== emIso(encontrado.data_atualizacao_global)
  ) {
    throw new ErroNoRascunho(
      "O edital mudou no PNCP depois que você abriu a proposta. Recarregue a página para ver a versão nova e aprovar.",
    );
  }

  if (!colunas.itens.some((item) => item.preco !== null)) {
    throw new ErroNoRascunho(
      "Cote pelo menos um item antes de aprovar a proposta.",
    );
  }

  return gravar(usuarioId, editalId, empresa, {
    ...colunas,
    aprovacao: versao(colunas, {
      editalAtualizadoEm: encontrado.data_atualizacao_global,
      empresa,
    }),
    aprovado_em: new Date(),
  });
}

// A versão aprovada, para o envio (models/envio-da-proposta.js): só quando
// a Aprovação vale para a versão atual (nada mudou desde o "aprovo", nem o
// edital no PNCP). Devolve { empresa, linha (com o link do edital no
// sistema de origem), aprovacao }, ou null.
async function aprovadaParaEnviar(usuarioId, editalId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const resultado = await database.query({
    text: `
      SELECT rascunhos_da_proposta.*, editais.data_atualizacao_global,
        editais.link_sistema_origem
      FROM rascunhos_da_proposta
      JOIN editais ON editais.id = rascunhos_da_proposta.edital_id
      WHERE usuario_id = $1 AND edital_id = $2 AND empresa_id = $3;
    `,
    values: [usuarioId, editalId, empresa.id],
  });
  const linha = resultado.rows[0];

  if (!linha?.aprovacao) return null;

  const atual = versao(linha, {
    editalAtualizadoEm: linha.data_atualizacao_global,
    empresa,
  });

  if (mudancas(linha.aprovacao, atual).length > 0) return null;

  return { empresa, linha, aprovacao: linha.aprovacao };
}

module.exports = {
  consultar,
  aprovadaParaEnviar,
  envioParaResposta,
  guardar,
  aprovar,
  ErroNoRascunho,
  ErroEditalNaoEncontrado,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
};
