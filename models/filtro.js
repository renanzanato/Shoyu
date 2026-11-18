const database = require("../infra/database.js");
const edital = require("./edital.js");
const ramo = require("./ramo.js");

const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
];

// Esferas do órgão no PNCP: federal, estadual, municipal e "não se aplica".
const ESFERAS = ["F", "E", "M", "N"];

const NUMERO_COM_PONTO = /^\d+(\.\d+)?$/;
const NUMERO_NEGATIVO = /^-\d+(\.\d+)?$/;
const INTEIRO_POSITIVO = /^[1-9]\d*$/;

// Erro de filtro inválido. Em `erros` vai a lista [{ filtro, mensagem }],
// com uma explicação para cada filtro recusado.
class ErroDeValidacao extends Error {
  constructor(erros) {
    super("Filtros inválidos.");

    this.name = "ErroDeValidacao";
    this.erros = erros;
  }
}

function validarValor(nome) {
  return (texto) => {
    if (NUMERO_NEGATIVO.test(texto)) {
      throw new Error(`O valor ${nome} não pode ser negativo.`);
    }

    if (!NUMERO_COM_PONTO.test(texto)) {
      throw new Error(
        `O valor ${nome} deve ser um número, com ponto nos centavos, como 1500.50.`,
      );
    }

    return Number(texto);
  };
}

// Um validador para cada filtro aceito, na ordem em que os erros são
// mostrados. Cada um recebe o texto que veio na URL e devolve o valor já
// convertido, ou lança um Error com a explicação.
const VALIDADORES = {
  palavra(texto) {
    if (texto.length < 2) {
      throw new Error("A palavra-chave precisa ter pelo menos 2 caracteres.");
    }

    if (texto.length > 100) {
      throw new Error("A palavra-chave pode ter no máximo 100 caracteres.");
    }

    return texto;
  },

  uf(texto) {
    const uf = texto.toUpperCase();

    if (!UFS.includes(uf)) {
      throw new Error(
        `A UF "${texto}" não existe. Use a sigla de um estado, como SP ou RJ.`,
      );
    }

    return uf;
  },

  codigo_ibge(texto) {
    if (!/^\d{7}$/.test(texto)) {
      throw new Error(
        "O código IBGE do município tem 7 dígitos, como 3550308.",
      );
    }

    return texto;
  },

  valor_min: validarValor("mínimo"),

  valor_max: validarValor("máximo"),

  incluir_sem_valor(texto) {
    if (texto !== "true" && texto !== "false") {
      throw new Error(
        "Use true para incluir ou false para esconder os editais sem valor informado.",
      );
    }

    return texto === "true";
  },

  prazo_dias(texto) {
    const dias = Number(texto);

    if (!INTEIRO_POSITIVO.test(texto) || dias > 365) {
      throw new Error(
        "O prazo deve ser um número inteiro de dias, de 1 a 365.",
      );
    }

    return dias;
  },

  modalidade(texto) {
    if (!INTEIRO_POSITIVO.test(texto)) {
      throw new Error(
        "A modalidade deve ser o código numérico do PNCP, como 6 (Pregão - Eletrônico) ou 8 (Dispensa).",
      );
    }

    return Number(texto);
  },

  esfera(texto) {
    const esfera = texto.toUpperCase();

    if (!ESFERAS.includes(esfera)) {
      throw new Error(
        `A esfera "${texto}" não existe. Use F (federal), E (estadual), M (municipal) ou N (não se aplica).`,
      );
    }

    return esfera;
  },

  ramo(texto) {
    if (!ramo.existe(texto)) {
      const ids = [...ramo.listar(), ramo.NAO_CLASSIFICADO].map(({ id }) => id);

      throw new Error(
        `O ramo "${texto}" não existe. Os ramos são: ${ids.join(", ")}.`,
      );
    }

    return texto;
  },
};

const FILTROS_ACEITOS = Object.keys(VALIDADORES);

// Confere os filtros como vieram da URL (tudo texto) e devolve só os
// informados, já convertidos. Filtro vazio conta como não informado.
// Se algum for inválido, lança ErroDeValidacao com todos os problemas.
function validar(entrada = {}) {
  const filtros = {};
  const erros = [];

  for (const nome of Object.keys(entrada)) {
    if (!FILTROS_ACEITOS.includes(nome)) {
      erros.push({
        filtro: nome,
        mensagem: `Filtro desconhecido. Os filtros aceitos são: ${FILTROS_ACEITOS.join(", ")}.`,
      });
    }
  }

  for (const nome of FILTROS_ACEITOS) {
    const bruto = entrada[nome];

    if (bruto === undefined || bruto === null) continue;

    // ?uf=SP&uf=RJ chega como lista.
    if (Array.isArray(bruto)) {
      erros.push({ filtro: nome, mensagem: "Informe um valor só." });
      continue;
    }

    const texto = String(bruto).trim();

    if (texto === "") continue;

    try {
      filtros[nome] = VALIDADORES[nome](texto);
    } catch (erro) {
      erros.push({ filtro: nome, mensagem: erro.message });
    }
  }

  if (filtros.valor_min > filtros.valor_max) {
    erros.push({
      filtro: "valor_min",
      mensagem: "O valor mínimo não pode ser maior que o valor máximo.",
    });
  }

  if (erros.length > 0) throw new ErroDeValidacao(erros);

  // Muitos editais não informam o valor. Ao filtrar por valor eles continuam
  // aparecendo, a não ser que o usuário peça para esconder. A escolha fica
  // explícita nos filtros, para não esconder nem mostrar nada sem avisar.
  const filtraPorValor =
    filtros.valor_min !== undefined || filtros.valor_max !== undefined;

  if (filtraPorValor && filtros.incluir_sem_valor === undefined) {
    filtros.incluir_sem_valor = true;
  }

  return filtros;
}

// Colunas do edital que a lista de resultados mostra.
const COLUNAS_DO_RESUMO = [
  "id",
  "numero_controle_pncp",
  "objeto_compra",
  "modalidade_id",
  "modalidade_nome",
  "orgao_razao_social",
  "orgao_esfera_id",
  "unidade_uf_sigla",
  "unidade_municipio_nome",
  "unidade_codigo_ibge",
  "valor_total_estimado",
  "data_encerramento_proposta",
  "ramos",
];

// Sempre só editais abertos; edital sem prazo conta como aberto.
const CONDICAO_DE_ABERTO =
  "(data_encerramento_proposta IS NULL OR data_encerramento_proposta >= now())";

// Condição do filtro palavra; `parametro` é o $n com o texto digitado.
// websearch_to_tsquery entende o que a pessoa digitou: todas as palavras
// precisam aparecer. texto_para_busca é a mesma preparação feita no texto do
// edital: sem ela, acento, maiúscula e plural atrapalhariam.
function condicaoDaPalavra(parametro) {
  return `busca @@ websearch_to_tsquery('portuguese', texto_para_busca(${parametro}))`;
}

// Devolve { condicoes, valores, valor }: valor(conteudo) guarda o conteúdo e
// devolve o $n dele. Os valores nunca entram direto no texto da consulta.
function novaConsulta() {
  const valores = [];

  return {
    condicoes: [CONDICAO_DE_ABERTO],
    valores,
    valor: (conteudo) => `$${valores.push(conteudo)}`,
  };
}

// Monta o WHERE da busca a partir de filtros já validados. Devolve as
// condições e os valores dos $1, $2... Com `consulta` (de novaConsulta),
// acrescenta as condições a ela.
function montarCondicoes(filtros, consulta = novaConsulta()) {
  const { condicoes, valores, valor } = consulta;

  if (filtros.palavra !== undefined) {
    condicoes.push(condicaoDaPalavra(valor(filtros.palavra)));
  }

  if (filtros.uf !== undefined) {
    condicoes.push(`unidade_uf_sigla = ${valor(filtros.uf)}`);
  }

  if (filtros.codigo_ibge !== undefined) {
    condicoes.push(`unidade_codigo_ibge = ${valor(filtros.codigo_ibge)}`);
  }

  if (filtros.modalidade !== undefined) {
    condicoes.push(`modalidade_id = ${valor(filtros.modalidade)}`);
  }

  if (filtros.esfera !== undefined) {
    condicoes.push(`orgao_esfera_id = ${valor(filtros.esfera)}`);
  }

  if (filtros.ramo !== undefined) {
    condicoes.push(`ramos @> ARRAY[${valor(filtros.ramo)}]::text[]`);
  }

  if (filtros.prazo_dias !== undefined) {
    // Edital sem prazo não tem como "fechar nos próximos dias": fica de fora.
    condicoes.push(
      `data_encerramento_proposta <= now() + make_interval(days => ${valor(filtros.prazo_dias)})`,
    );
  }

  const faixaDeValor = [];

  if (filtros.valor_min !== undefined) {
    faixaDeValor.push(`valor_total_estimado >= ${valor(filtros.valor_min)}`);
  }

  if (filtros.valor_max !== undefined) {
    faixaDeValor.push(`valor_total_estimado <= ${valor(filtros.valor_max)}`);
  }

  if (filtros.incluir_sem_valor === false) {
    faixaDeValor.push("valor_total_estimado IS NOT NULL");
  }

  if (faixaDeValor.length > 0) {
    const dentroDaFaixa = `(${faixaDeValor.join(" AND ")})`;

    condicoes.push(
      filtros.incluir_sem_valor === true
        ? `(${dentroDaFaixa} OR valor_total_estimado IS NULL)`
        : dentroDaFaixa,
    );
  }

  return { condicoes, valores };
}

// Colunas usadas só para montar os links; não vão na resposta.
const COLUNAS_DOS_LINKS = [
  "link_sistema_origem",
  "orgao_cnpj",
  "ano_compra",
  "sequencial_compra",
];

// Quantos itens que bateram com a palavra vão junto de cada edital.
const ITENS_ENCONTRADOS_POR_EDITAL = 3;

// Tipos de documento do PNCP, na ordem em que servem de arquivo principal:
// Edital, Aviso de Contratação Direta (dispensa) e Termo de Referência.
// Os outros tipos vêm depois.
const TIPOS_DO_ARQUIVO_PRINCIPAL = [2, 1, 4];

// Monta a busca que escolhe os itens que mostrar. O edital já foi encontrado
// pela busca completa; para o item, basta ter uma das palavras. Os que têm
// mais delas vêm primeiro. Palavras excluídas com - ficam de fora: senão
// qualquer item sem elas seria escolhido.
// "luva -cirurgica nitrílica" -> "luva or nitrílica"
function consultaDosItens(palavra) {
  if (typeof palavra !== "string") return null;

  const termos = (palavra.match(/"[^"]*"|\S+/g) ?? []).filter(
    (termo) => !termo.startsWith("-") && termo.toLowerCase() !== "or",
  );

  return termos.length > 0 ? termos.join(" or ") : null;
}

// Busca os editais que passam pelas condições, do prazo mais próximo para o
// mais distante. Devolve { total, editais }: o total é de todos os
// encontrados, não só os da página.
//
// Além do resumo, cada edital traz o que é preciso para avisar alguém dele
// sem abrir o edital inteiro: os links, o arquivo principal e os itens que
// batem com consultaDeItens (ver consultaDosItens). Item que contradiz algum
// dos `ramos` não é mostrado (ver ramo.contradizRamo).
async function buscarOnde(
  { condicoes, valores, consultaDeItens, ramos },
  { pagina = 1, porPagina = 20 } = {},
) {
  const onde = condicoes.join("\n        AND ");

  const contagem = await database.query({
    text: `
      SELECT count(*)::int AS total
      FROM editais
      WHERE ${onde};
    `,
    values: valores,
  });

  const limite = `$${valores.length + 1}`;
  const deslocamento = `$${valores.length + 2}`;
  const parametroDosItens = `$${valores.length + 3}`;
  const tipos = `$${valores.length + 4}`;

  // Primeiro escolhe os editais da página; só para eles busca o arquivo
  // principal e os itens.
  const encontrados = await database.query({
    text: `
      WITH pagina AS (
        SELECT
          ${[...COLUNAS_DO_RESUMO, ...COLUNAS_DOS_LINKS, "detalhes_coletados_em"].join(", ")}
        FROM editais
        WHERE ${onde}
        -- Sem prazo vai para o fim. O id desempata, para a paginação não
        -- repetir nem pular edital.
        ORDER BY data_encerramento_proposta ASC NULLS LAST, id
        LIMIT ${limite} OFFSET ${deslocamento}
      ),
      consulta AS (
        -- A mesma preparação do texto da busca do edital (acento, maiúscula
        -- e plural). Sem palavra fica NULL, e nenhum item é escolhido.
        SELECT websearch_to_tsquery(
          'portuguese',
          texto_para_busca(${parametroDosItens}::text)
        ) AS busca
      )
      SELECT
        pagina.*,
        principal.arquivo AS arquivo_principal,
        coalesce(encontrados.itens, '[]'::jsonb) AS itens_encontrados
      FROM pagina
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object(
          'titulo', arquivos.titulo,
          'tipo_documento_nome', arquivos.tipo_documento_nome,
          'url', arquivos.url
        ) AS arquivo
        FROM arquivos
        WHERE arquivos.edital_id = pagina.id
        -- Pelo tipo e, dentro do tipo, a versão mais recente.
        ORDER BY
          coalesce(
            array_position(${tipos}::int[], arquivos.tipo_documento_id),
            cardinality(${tipos}::int[]) + 1
          ),
          arquivos.data_publicacao_pncp DESC NULLS LAST,
          arquivos.sequencial_documento DESC
        LIMIT 1
      ) AS principal ON true
      LEFT JOIN LATERAL (
        -- Todos os itens com a palavra, na ordem: com filtro de ramo, os que
        -- contradizem o ramo saem em seguida (models/ramo.js), e só então
        -- ficam os primeiros.
        SELECT
          jsonb_agg(
            jsonb_build_object(
              'numero_item', numero_item,
              'descricao', descricao,
              'quantidade', quantidade,
              'unidade_medida', unidade_medida,
              'valor_unitario_estimado', valor_unitario_estimado
            )
            ORDER BY posicao
          ) AS itens
        FROM (
          SELECT
            itens.*,
            row_number() OVER (
              ORDER BY ts_rank(vetor, consulta.busca) DESC, itens.numero_item
            ) AS posicao
          FROM itens
          CROSS JOIN consulta
          CROSS JOIN LATERAL to_tsvector(
            'portuguese',
            texto_para_busca(itens.descricao)
          ) AS vetor
          WHERE itens.edital_id = pagina.id
            AND vetor @@ consulta.busca
        ) AS com_a_palavra
      ) AS encontrados ON true
      ORDER BY pagina.data_encerramento_proposta ASC NULLS LAST, pagina.id;
    `,
    values: [
      ...valores,
      porPagina,
      (pagina - 1) * porPagina,
      consultaDeItens,
      TIPOS_DO_ARQUIVO_PRINCIPAL,
    ],
  });

  return {
    total: contagem.rows[0].total,
    editais: encontrados.rows.map((linha) => {
      const resumo = {};
      const itens = linha.itens_encontrados.filter(
        (item) => !ramos.some((id) => ramo.contradizRamo(id, item.descricao)),
      );

      for (const coluna of COLUNAS_DO_RESUMO) resumo[coluna] = linha[coluna];

      return {
        ...resumo,
        // O pg devolve numeric como texto.
        valor_total_estimado:
          linha.valor_total_estimado === null
            ? null
            : Number(linha.valor_total_estimado),
        ...edital.links(linha),
        arquivo_principal: linha.arquivo_principal,
        detalhes_coletados_em: linha.detalhes_coletados_em,
        itens_encontrados: itens.slice(0, ITENS_ENCONTRADOS_POR_EDITAL),
        total_itens_encontrados: itens.length,
      };
    }),
  };
}

// Busca os editais abertos que passam pelos filtros (já validados). Ver
// buscarOnde.
function buscar(filtros = {}, paginacao) {
  return buscarOnde(
    {
      ...montarCondicoes(filtros),
      consultaDeItens: consultaDosItens(filtros.palavra),
      ramos: filtros.ramo === undefined ? [] : [filtros.ramo],
    },
    paginacao,
  );
}

// Busca os editais abertos que interessam a uma empresa (uma linha da tabela
// empresas), com os mesmos filtros da busca acima:
// - interesse: o edital tem algum dos ramos da empresa OU alguma das
//   palavras-chave próprias dela. As palavras-chave ampliam o que os ramos
//   trazem, e cada uma vale como o filtro palavra.
// - UF: uma das ufs_de_interesse. Sem nenhuma, vale o Brasil todo.
// - contatoId (opcional): deixa de fora o que esse contato já recebeu
//   (tabela envios).
// Empresa sem ramo e sem palavra-chave não tem interesse em nada: devolve
// a lista vazia em vez de todos os editais.
async function buscarParaEmpresa(
  empresa,
  { contatoId, filtros = {}, ...paginacao } = {},
) {
  const montada = condicoesParaEmpresa(empresa, { contatoId, filtros });

  if (montada === null) return { total: 0, editais: [] };

  return buscarOnde(montada, paginacao);
}

// Monta as condições de buscarParaEmpresa. Devolve { condicoes, valores,
// consultaDeItens, ramos }, ou null quando a empresa não tem ramo nem
// palavra-chave.
function condicoesParaEmpresa(
  { ramos = [], ufs_de_interesse = [], palavras_chave = [] },
  { contatoId, filtros = {} },
) {
  const consulta = novaConsulta();
  const { condicoes, valores, valor } = consulta;
  const palavras = palavrasDaEmpresa(palavras_chave);

  const interesse = [];

  if (ramos.length > 0) {
    interesse.push(`ramos && ${valor(ramos)}::text[]`);
  }

  for (const palavra of palavras) {
    interesse.push(condicaoDaPalavra(valor(palavra)));
  }

  if (interesse.length === 0) return null;

  condicoes.push(`(${interesse.join(" OR ")})`);

  if (ufs_de_interesse.length > 0) {
    condicoes.push(
      `unidade_uf_sigla = ANY(${valor(ufs_de_interesse)}::text[])`,
    );
  }

  if (contatoId !== undefined) {
    condicoes.push(`
      NOT EXISTS (
        SELECT 1 FROM envios
        WHERE envios.edital_id = editais.id
          AND envios.contato_id = ${valor(contatoId)}
      )
    `);
  }

  // Os filtros da busca (já validados) restringem o que o interesse trouxe.
  montarCondicoes(filtros, consulta);

  // Mostra os itens que têm qualquer uma das palavras de qualquer
  // palavra-chave, ou da palavra buscada.
  const consultasDosItens = [...palavras, filtros.palavra]
    .map(consultaDosItens)
    .filter(Boolean);

  return {
    condicoes,
    valores,
    consultaDeItens:
      consultasDosItens.length > 0 ? consultasDosItens.join(" or ") : null,
    ramos,
  };
}

// Quantos editais, no máximo, entram na conta da nota de uma empresa. Os de
// prazo mais próximo vêm primeiro; passado o limite, os mais distantes ficam
// de fora.
const LIMITE_DE_CANDIDATOS = 3000;

// Os editais que interessam à empresa (mesmas condições de
// buscarParaEmpresa), só com o que a nota e os motivos precisam: ramos,
// objeto, local, prazo e, com `comItens`, a descrição de cada item.
async function candidatosParaEmpresa(
  empresa,
  {
    contatoId,
    filtros = {},
    comItens = false,
    limite = LIMITE_DE_CANDIDATOS,
  } = {},
) {
  const montada = condicoesParaEmpresa(empresa, { contatoId, filtros });

  if (montada === null) return [];

  const { condicoes, valores } = montada;

  const resultado = await database.query({
    text: `
      SELECT
        editais.id, editais.ramos, editais.objeto_compra,
        editais.unidade_uf_sigla, editais.unidade_municipio_nome,
        editais.unidade_codigo_ibge, editais.data_encerramento_proposta,
        editais.resumo,
        ${
          comItens
            ? `coalesce((
                SELECT jsonb_agg(
                  jsonb_build_object('numero_item', numero_item, 'descricao', descricao)
                  ORDER BY numero_item
                )
                FROM itens WHERE itens.edital_id = editais.id
              ), '[]'::jsonb)`
            : "'[]'::jsonb"
        } AS itens
      FROM editais
      WHERE ${condicoes.join("\n        AND ")}
      ORDER BY editais.data_encerramento_proposta ASC NULLS LAST, editais.id
      LIMIT $${valores.length + 1};
    `,
    values: [...valores, limite],
  });

  return resultado.rows;
}

// Os editais com esses ids, no formato de buscarOnde e na ordem dos ids.
// `consultaDeItens` e `ramos` escolhem os itens mostrados (ver buscarOnde).
async function buscarPorIds(ids, { consultaDeItens = null, ramos = [] } = {}) {
  if (ids.length === 0) return [];

  const { editais } = await buscarOnde(
    {
      condicoes: [CONDICAO_DE_ABERTO, "id = ANY($1::uuid[])"],
      valores: [ids],
      consultaDeItens,
      ramos,
    },
    { pagina: 1, porPagina: ids.length },
  );

  const porId = new Map(
    editais.map((encontrado) => [encontrado.id, encontrado]),
  );

  return ids.map((id) => porId.get(id)).filter(Boolean);
}

// As palavras-chave da empresa que valem: sem espaços nas pontas e sem as
// vazias.
function palavrasDaEmpresa(palavrasChave = []) {
  return palavrasChave
    .map((palavra) => palavra.trim())
    .filter((palavra) => palavra !== "");
}

exports.ErroDeValidacao = ErroDeValidacao;
exports.LIMITE_DE_CANDIDATOS = LIMITE_DE_CANDIDATOS;
exports.candidatosParaEmpresa = candidatosParaEmpresa;
exports.buscarPorIds = buscarPorIds;
exports.FILTROS_ACEITOS = FILTROS_ACEITOS;
exports.validar = validar;
exports.consultaDosItens = consultaDosItens;
exports.buscar = buscar;
exports.buscarParaEmpresa = buscarParaEmpresa;
