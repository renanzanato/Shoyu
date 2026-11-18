// O caminho da página inicial: cadastra a empresa pelo CNPJ (POST
// /api/v1/empresas) e lista as oportunidades dela (GET
// /api/v1/empresas/<cnpj>/oportunidades). Roda no navegador; o fetch vem de
// fora para os testes poderem simular a API.

// A partir de 20 editais, a página mostra "Ver mais editais".
const POR_PAGINA = 20;

const MENSAGENS = {
  cnpjIncompleto: "CNPJ inválido. Confira os 14 caracteres.",
  naoEncontrada: "Não achamos esse CNPJ na Receita Federal.",
  semEditais:
    "Nenhum edital aberto combina com esta empresa agora. Novos editais chegam todo dia.",
  erro: "A consulta está com problema agora. Tente de novo em alguns minutos.",
  sugestao:
    "Tente ajustar as palavras-chave da empresa (o que ela vende) ou procurar em outras UFs.",
};

class ErroDaApi extends Error {
  constructor(status, corpo) {
    super(corpo?.erro ?? `A API respondeu ${status}.`);
    this.status = status;
  }
}

async function chamar(fetch, url, opcoes) {
  const resposta = await fetch(url, opcoes);
  const corpo = await resposta.json().catch(() => null);

  if (!resposta.ok) throw new ErroDaApi(resposta.status, corpo);

  return corpo;
}

function urlDasOportunidades(cnpj, pagina) {
  return `/api/v1/empresas/${encodeURIComponent(cnpj)}/oportunidades?por_pagina=${POR_PAGINA}&pagina=${pagina}`;
}

// Uma página das oportunidades de uma empresa já cadastrada.
async function buscarPagina(cnpj, pagina, { fetch }) {
  const corpo = await chamar(fetch, urlDasOportunidades(cnpj, pagina));

  return {
    pagina: corpo.pagina,
    totalPaginas: corpo.total_paginas,
    editais: corpo.editais,
  };
}

function estadoDoErro(erro) {
  if (erro instanceof ErroDaApi && erro.status === 400) {
    return { estado: "cnpj_invalido", mensagem: erro.message };
  }

  if (erro instanceof ErroDaApi && erro.status === 404) {
    return { estado: "nao_encontrada", mensagem: MENSAGENS.naoEncontrada };
  }

  return { estado: "erro", mensagem: MENSAGENS.erro };
}

// Devolve o estado para a página mostrar:
// - "encontrou": { empresa, aviso, total, pagina, totalPaginas, editais,
//   certidoes }; certidoes são as já consultadas da empresa, para o card
//   contar os documentos que faltam
// - "sem_editais": { empresa, aviso, mensagem, sugestao }
// - "cnpj_invalido", "nao_encontrada" ou "erro": { mensagem }
async function buscarOportunidades(cnpj, { fetch }) {
  const caracteres = String(cnpj ?? "").replace(/[^A-Za-z0-9]/g, "");

  if (caracteres.length !== 14) {
    return { estado: "cnpj_invalido", mensagem: MENSAGENS.cnpjIncompleto };
  }

  try {
    const { empresa, aviso } = await chamar(fetch, "/api/v1/empresas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cnpj }),
    });

    const corpo = await chamar(fetch, urlDasOportunidades(empresa.cnpj, 1));

    if (corpo.total === 0) {
      return {
        estado: "sem_editais",
        empresa,
        aviso,
        mensagem: corpo.motivo_da_lista_vazia ?? MENSAGENS.semEditais,
        sugestao: MENSAGENS.sugestao,
      };
    }

    return {
      estado: "encontrou",
      empresa,
      aviso,
      total: corpo.total,
      pagina: corpo.pagina,
      totalPaginas: corpo.total_paginas,
      editais: corpo.editais,
      certidoes: corpo.certidoes ?? {},
    };
  } catch (erro) {
    return estadoDoErro(erro);
  }
}

// Quantos ids a rota de resumos aceita por pedido.
const RESUMOS_POR_PEDIDO = 20;

// Pede à IA o resumo dos editais que estão na tela (POST
// /api/v1/editais/resumos), em pedidos de até 20. Devolve { [id]: resumo
// ou null }. Se a API falhar, devolve o que conseguiu: o card fica com o
// objeto original, sem mensagem de erro.
async function buscarResumos(ids, { fetch }) {
  const resumos = {};

  for (let inicio = 0; inicio < ids.length; inicio += RESUMOS_POR_PEDIDO) {
    try {
      const corpo = await chamar(fetch, "/api/v1/editais/resumos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: ids.slice(inicio, inicio + RESUMOS_POR_PEDIDO),
        }),
      });

      Object.assign(resumos, corpo?.resumos);
    } catch {
      // Sem resumo agora: segue com os próximos.
    }
  }

  return resumos;
}

exports.buscarResumos = buscarResumos;
exports.buscarOportunidades = buscarOportunidades;
exports.buscarPagina = buscarPagina;
