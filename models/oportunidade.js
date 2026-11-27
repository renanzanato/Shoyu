const catalogo = require("./catalogo.js");
const encaixe = require("./encaixe.js");
const ramo = require("./ramo.js");

const MOTIVO_SEM_INTERESSE =
  "A empresa não tem ramo nem palavra-chave. Diga o que ela vende para o Shoyu procurar editais.";
const MOTIVO_SEM_EDITAIS_CONFERIDOS =
  "O catálogo está sem editais abertos conferidos no momento. Tente novamente mais tarde.";

// Até quantos caracteres da descrição do item vão no motivo.
const TAMANHO_DO_ITEM_NO_MOTIVO = 80;

// Em que UFs procurar: a UF pedida na busca; senão as UFs de interesse da
// empresa. Sem uma escolha explícita, procura no Brasil todo. A UF da sede
// ainda melhora a nota dos editais próximos, mas não exclui os demais.
function ufsDaBusca(empresa, filtros = {}) {
  if (filtros.uf !== undefined) return [filtros.uf];
  if (empresa.ufs_de_interesse?.length > 0) return empresa.ufs_de_interesse;

  return [];
}

function cortar(descricao) {
  const limpa = String(descricao ?? "")
    .replace(/\s+/g, " ")
    .trim();

  return limpa.length > TAMANHO_DO_ITEM_NO_MOTIVO
    ? `${limpa.slice(0, TAMANHO_DO_ITEM_NO_MOTIVO).trimEnd()}...`
    : limpa;
}

function motivoDeLocalizacao(empresa, edital) {
  if (
    empresa.codigo_ibge &&
    edital.unidade_codigo_ibge === empresa.codigo_ibge
  ) {
    const cidade = [edital.unidade_municipio_nome, edital.unidade_uf_sigla]
      .filter(Boolean)
      .join("/");

    return {
      tipo: "localizacao",
      descricao: `Edital na sua cidade (${cidade})`,
    };
  }

  if (empresa.uf_sigla && edital.unidade_uf_sigla === empresa.uf_sigla) {
    return {
      tipo: "localizacao",
      descricao: `Edital no seu estado (${empresa.uf_sigla})`,
    };
  }

  return null;
}

// Por que o edital combinou com a empresa, em linguagem simples. Cada motivo
// é { tipo, descricao }, nesta ordem:
// - ramo: um para cada ramo da empresa que o edital tem;
// - palavra_chave: uma palavra-chave da empresa no objeto;
// - item: uma palavra-chave num item (o primeiro item que a tem);
// - localizacao: o edital é na cidade ou no estado da empresa.
// A localização sozinha não é motivo: sem ramo nem palavra-chave, a lista
// volta vazia. `achados` (de encaixe.palavrasNoEdital) pode vir pronto.
function motivos(
  empresa,
  edital,
  achados = encaixe.palavrasNoEdital(empresa.palavras_chave ?? [], edital),
) {
  const doEdital = edital.ramos ?? [];

  const lista = [
    ...(empresa.ramos ?? [])
      .filter((id) => doEdital.includes(id))
      .map((id) => ({
        tipo: "ramo",
        descricao: `Seu ramo (${(ramo.nome(id) ?? id).toLowerCase()}) combina com o objeto do edital`,
      })),
    ...achados.noObjeto.map((palavra) => ({
      tipo: "palavra_chave",
      descricao: `O objeto menciona ‘${palavra}’`,
    })),
    ...achados.nosItens.map(({ numero_item, descricao }) => ({
      tipo: "item",
      descricao: `O item ${numero_item} pede ‘${cortar(descricao)}’`,
    })),
  ];

  if (lista.length === 0) return [];

  const localizacao = motivoDeLocalizacao(empresa, edital);

  if (localizacao) lista.push(localizacao);

  // O mesmo texto não aparece duas vezes (duas palavras-chave achadas no
  // mesmo item, por exemplo).
  const vistos = new Set();

  return lista.filter(({ tipo, descricao }) => {
    const chave = `${tipo}:${descricao}`;

    if (vistos.has(chave)) return false;

    vistos.add(chave);

    return true;
  });
}

function prazoParaOrdenar(edital) {
  return edital.data_encerramento_proposta
    ? new Date(edital.data_encerramento_proposta).getTime()
    : Infinity;
}

// Maior nota primeiro; empate, o prazo mais próximo (sem prazo por último);
// depois o id, para a paginação não repetir nem pular edital.
function comparar(a, b) {
  return (
    b.nota - a.nota ||
    prazoParaOrdenar(a) - prazoParaOrdenar(b) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

// Lista as Oportunidades abertas para a empresa (uma linha da tabela
// empresas), do maior ao menor Encaixe:
// - interesse: algum dos ramos dela ou alguma das palavras-chave dela;
// - UF: ver ufsDaBusca;
// - filtros: os da consulta de editais (models/catalogo.js), já validados.
// Cada edital traz `nota`, `detalhamento` (models/encaixe.js) e `motivos`.
// Edital com nota 0 ou sem motivo não aparece.
// Devolve { total, editais, foraDasNovas, ufs, motivoDaListaVazia }.
async function listar(
  empresa,
  {
    filtros = {},
    pagina = 1,
    porPagina = 20,
    contatoId,
    agora = new Date(),
  } = {},
) {
  const ramos = empresa.ramos ?? [];
  const palavrasChave = (empresa.palavras_chave ?? []).filter(
    (palavra) => palavra.trim() !== "",
  );
  const ufs = ufsDaBusca(empresa, filtros);
  const { uf, ...outrosFiltros } = filtros;

  if (ramos.length === 0 && palavrasChave.length === 0) {
    return {
      total: 0,
      editais: [],
      foraDasNovas: [],
      ufs,
      motivoDaListaVazia: MOTIVO_SEM_INTERESSE,
    };
  }

  const busca = { ramos, ufs_de_interesse: ufs, palavras_chave: palavrasChave };
  const { candidatos, catalogoDisponivel } =
    await catalogo.candidatosParaEmpresa(busca, {
      contatoId,
      filtros: outrosFiltros,
      comItens: palavrasChave.length > 0,
      agora,
    });

  if (candidatos.length === 0) {
    return {
      total: 0,
      editais: [],
      foraDasNovas: [],
      ufs,
      motivoDaListaVazia: catalogoDisponivel
        ? null
        : MOTIVO_SEM_EDITAIS_CONFERIDOS,
    };
  }

  const avaliados = [];
  // Os que combinam, mas a empresa não pode (ou o Shoyu não confirmou que
  // pode) mandar uma proposta nova agora.
  const foraDasNovas = [];

  for (const candidato of candidatos) {
    const achados = encaixe.palavrasNoEdital(palavrasChave, candidato);
    const resultado = encaixe.calcularEncaixe(empresa, candidato, {
      agora,
      achados,
    });
    const porque = motivos(empresa, candidato, achados);

    if (resultado === null || resultado.nota === 0 || porque.length === 0) {
      continue;
    }

    const decisao = candidato.elegibilidade;

    if (decisao !== null && decisao.status !== "aberto") {
      foraDasNovas.push({
        id: candidato.id,
        numero_controle_pncp: candidato.numero_controle_pncp,
        objeto_compra: candidato.objeto_compra,
        resumo: candidato.resumo ?? null,
        nota: resultado.nota,
        elegibilidade: decisao,
      });
      continue;
    }

    avaliados.push({
      ...candidato,
      ...resultado,
      motivos: porque,
    });
  }

  foraDasNovas.sort((a, b) => b.nota - a.nota);
  avaliados.sort(comparar);

  const daPagina = avaliados.slice(
    (pagina - 1) * porPagina,
    pagina * porPagina,
  );

  // Hidratação coesa apenas da página (arquivo principal, itens relevantes e
  // exigências lidas), reutilizando a Elegibilidade e a Confirmação na origem
  // já avaliadas pelo catálogo.
  const editais = await catalogo.hidratarPagina(daPagina, {
    palavrasChave,
    palavra: outrosFiltros.palavra,
    ramos,
  });

  return {
    total: avaliados.length,
    editais,
    foraDasNovas,
    ufs,
    motivoDaListaVazia: null,
  };
}

exports.MOTIVO_SEM_INTERESSE = MOTIVO_SEM_INTERESSE;
exports.ufsDaBusca = ufsDaBusca;
exports.motivos = motivos;
exports.listar = listar;
