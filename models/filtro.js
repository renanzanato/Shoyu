const database = require("../infra/database.js");
const arquivo = require("./arquivo.js");
const edital = require("./edital.js");
const elegibilidade = require("./elegibilidade.js");
const confirmacaoNaOrigem = require("./confirmacao-na-origem.js");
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

// Por quantas horas a conferência de um edital no PNCP vale como garantia.
// A coleta incremental roda de hora em hora: 3 horas aguentam duas falhas
// seguidas.
const HORAS_DE_GARANTIA = 3;

// A confirmação da fase na plataforma de origem que ainda vale (tabela
// conferencias_na_origem; regras em models/confirmacao-na-origem.js):
// confirmada ("aceitando" ou "nao_aceitando"), dentro da validade e sem o
// PNCP ter republicado o edital depois dela. Tentativa que falhou e fase
// desconhecida não decidem nada.
const VALIDA_NA_ORIGEM = `
  conferencias_na_origem.edital_id = editais.id
  AND conferencias_na_origem.estado IN ('aceitando', 'nao_aceitando')
  AND conferencias_na_origem.confirmado_em IS NOT NULL
  AND conferencias_na_origem.valido_ate >= now()
  AND (
    editais.data_atualizacao_global IS NULL
    OR editais.data_atualizacao_global <= conferencias_na_origem.confirmado_em
  )
`;

function daOrigem(coluna) {
  return `(
    SELECT conferencias_na_origem.${coluna}
    FROM conferencias_na_origem
    WHERE ${VALIDA_NA_ORIGEM}
  )`;
}

const FASE_NA_ORIGEM = daOrigem("fase");
const ENCERRAMENTO_NA_ORIGEM = daOrigem("encerramento");
const ABERTA_NA_ORIGEM = `coalesce(
  ${FASE_NA_ORIGEM} = 'aberta'
    AND (${ENCERRAMENTO_NA_ORIGEM} IS NULL OR ${ENCERRAMENTO_NA_ORIGEM} >= now()),
  false
)`;

// O contrato ou a ata (não cancelada) mais recente da compra, para a
// elegibilidade (models/elegibilidade.js).
const ATO_DA_COMPRA = `(
  SELECT jsonb_build_object(
    'tipo', atos_da_compra.tipo,
    'numero_controle_pncp', atos_da_compra.numero_controle_pncp,
    'data_assinatura', atos_da_compra.data_assinatura,
    'fornecedor', atos_da_compra.fornecedor
  )
  FROM atos_da_compra
  WHERE atos_da_compra.numero_controle_pncp_compra = editais.numero_controle_pncp
    AND NOT atos_da_compra.cancelado
  ORDER BY atos_da_compra.data_assinatura DESC NULLS LAST
  LIMIT 1
) AS ato_da_compra`;

// A conferência na origem, inteira (vencida ou não): a elegibilidade
// decide com models/confirmacao-na-origem.js o que ainda vale.
const ORIGEM_PARA_A_ELEGIBILIDADE = `(
  SELECT jsonb_build_object(
    'plataforma', conferencias_na_origem.plataforma,
    'url', conferencias_na_origem.url,
    'estado', conferencias_na_origem.estado,
    'fase', conferencias_na_origem.fase,
    'texto', conferencias_na_origem.texto,
    'encerramento', conferencias_na_origem.encerramento,
    'motivo', conferencias_na_origem.motivo,
    'confirmado_em', conferencias_na_origem.confirmado_em,
    'valido_ate', conferencias_na_origem.valido_ate,
    'conferido_em', conferencias_na_origem.conferido_em,
    'tentativa_resultado', conferencias_na_origem.tentativa_resultado
  )
  FROM conferencias_na_origem
  WHERE conferencias_na_origem.edital_id = editais.id
) AS origem`;

// O estado na origem que a elegibilidade e as páginas usam.
function origemParaAElegibilidade(linha, agora = new Date()) {
  return confirmacaoNaOrigem.estadoNaOrigem(linha, linha.origem ?? null, agora);
}

// Aceitando na origem (confirmação válida), o prazo que vale é o da
// plataforma; senão, o do PNCP.
function prazoQueVale(linha) {
  const naOrigem = origemParaAElegibilidade(linha);

  return naOrigem.estado === "aceitando" && naOrigem.encerramento
    ? naOrigem.encerramento
    : linha.data_encerramento_proposta;
}

function decisaoDeElegibilidade(linha) {
  return elegibilidade.avaliarElegibilidade(linha, {
    avisos: linha.avisos ?? [],
    origem: origemParaAElegibilidade(linha),
  });
}

// Sempre só editais abertos (edital sem prazo conta como aberto) e
// conferidos há pouco, no PNCP (models/coleta.js) ou na plataforma de
// origem (models/conferencia-na-origem.js): se as conferências pararem, o
// edital some da busca em vez de aparecer com dado velho. Aberta na origem
// vale mesmo com o prazo do PNCP vencido: o prazo da plataforma é o que
// vale.
const CONDICAO_DE_ABERTO = `(
  ${ABERTA_NA_ORIGEM}
  OR (
    (data_encerramento_proposta IS NULL OR data_encerramento_proposta >= now())
    AND EXISTS (
      SELECT 1 FROM conferencias
      WHERE conferencias.edital_id = editais.id
        AND conferencias.conferido_em >= now() - interval '${HORAS_DE_GARANTIA} hours'
    )
  )
)`;

async function temEditaisAbertosConferidos() {
  const { rows } = await database.query(`
    SELECT EXISTS (
      SELECT 1 FROM editais WHERE ${CONDICAO_DE_ABERTO}
    ) AS existe;
  `);

  return rows[0].existe;
}

// Os itens do edital que models/elegibilidade.js conta. Item sem a situação
// conta como em andamento: sem saber, não tira o edital.
const CONTAGEM_DOS_ITENS = `
  (
    SELECT count(*)::int
    FROM itens
    WHERE itens.edital_id = editais.id
      AND (itens.dados_pncp->>'temResultado')::boolean
  ) AS itens_com_resultado,
  (
    SELECT count(*)::int FROM itens WHERE itens.edital_id = editais.id
  ) AS total_itens,
  (
    SELECT count(*)::int
    FROM itens
    WHERE itens.edital_id = editais.id
      AND coalesce(itens.dados_pncp->>'situacaoCompraItem', '1') = '1'
  ) AS itens_em_andamento`;

// Os mesmos padrões do texto e dos avisos de models/elegibilidade.js, no
// texto sem acento e em minúsculas.
function semAcentosEmSql(coluna) {
  return `lower(unaccent(coalesce(${coluna}, '')))`;
}

const NO_ESCOPO_DO_COMPRAS_GOV = `(
  modalidade_id = ${elegibilidade.PREGAO_ELETRONICO}
  -- Como o new URL() de models/elegibilidade.js: ignora espaços nas pontas
  -- e um usuário antes do host (https://usuario@host/).
  AND btrim(coalesce(link_sistema_origem, ''), E' \\t\\n\\r') ~* '^https?://([^/?#]*@)?([^/?#:@]*\\.)?(${elegibilidade.DOMINIOS_DO_COMPRAS_GOV.map((dominio) => dominio.replaceAll(".", "\\.")).join("|")})([/:?#]|$)'
)`;

function avisoDoTipo(tipos) {
  return elegibilidade.TIPOS_DE_AVISO.filter(({ tipo }) => tipos.includes(tipo))
    .map(({ padrao }) => padrao.source)
    .join("|");
}

// Tudo o que models/elegibilidade.js decide que não está aberto (encerrado,
// suspenso ou não confirmado), em SQL e na mesma ordem, para sair também
// do total e da paginação. Fica só o que ela deixa aberto, sem decisão ou
// com uma restrição que a pessoa precisa ver (convocados,
// pré-qualificação).
//
// Cada regra é um fragmento nomeado que diz quando o edital PASSA. O filtro
// junta os fragmentos; models/monitoramento.js usa os mesmos fragmentos, na
// mesma ordem, para contar por que cada edital ficou de fora
// (MOTIVOS_DE_EXCLUSAO). Assim a contagem não descola do filtro.
//
// 1. Os fatos do PNCP que fecham a licitação: nem a origem desfaz.

// Contrato ou ata que o PNCP liga à compra: a disputa já aconteceu. Só nas
// modalidades com disputa.
const SEM_ATO_DA_COMPRA = `(
  modalidade_id IS NULL
  OR modalidade_id NOT IN (${elegibilidade.MODALIDADES_COM_DISPUTA.join(", ")})
  OR NOT EXISTS (
    SELECT 1 FROM atos_da_compra
    WHERE atos_da_compra.numero_controle_pncp_compra = editais.numero_controle_pncp
      AND NOT atos_da_compra.cancelado
  )
)`;

// Revogada, anulada ou suspensa no PNCP.
const SITUACAO_QUE_ACEITA = `(
  situacao_compra_id IS NULL
  OR situacao_compra_id NOT IN (${elegibilidade.SITUACOES_SEM_PROPOSTA.join(", ")})
)`;

// Item com resultado: a disputa já aconteceu. No credenciamento, não.
const SEM_ITEM_COM_RESULTADO = `(
  modalidade_id IS NOT DISTINCT FROM ${elegibilidade.CREDENCIAMENTO}
  OR NOT EXISTS (
    SELECT 1 FROM itens
    WHERE itens.edital_id = editais.id
      AND (itens.dados_pncp->>'temResultado')::boolean
  )
)`;

// Algum item em andamento (ou nenhum item conhecido).
const ALGUM_ITEM_EM_ANDAMENTO = `(
  NOT EXISTS (SELECT 1 FROM itens WHERE itens.edital_id = editais.id)
  OR EXISTS (
    SELECT 1 FROM itens
    WHERE itens.edital_id = editais.id
      AND (
        coalesce(itens.dados_pncp->>'situacaoCompraItem', '1') = '1'
        OR (
          modalidade_id = ${elegibilidade.CREDENCIAMENTO}
          AND (itens.dados_pncp->>'temResultado')::boolean
        )
      )
  )
)`;

const FATOS_DO_PNCP = `(
  ${SEM_ATO_DA_COMPRA}
  AND ${SITUACAO_QUE_ACEITA}
  AND ${SEM_ITEM_COM_RESULTADO}
  AND ${ALGUM_ITEM_EM_ANDAMENTO}
)`;

// 2. A fase na origem: encerrada, suspensa ou com o prazo dela vencido.
const NADA_FECHOU_NA_ORIGEM = `(
  coalesce(${FASE_NA_ORIGEM}, '') NOT IN ('encerrada', 'suspensa')
  AND NOT coalesce(
    ${FASE_NA_ORIGEM} = 'aberta' AND ${ENCERRAMENTO_NA_ORIGEM} < now(),
    false
  )
)`;

// 3. Os prazos do PNCP e, no pregão do Compras.gov.br, o texto e os
// avisos. Não valem quando a origem diz que está aberta.

// Ainda não abriu no PNCP (a origem aberta vale antes deste bloco).
const JA_ABRIU_NO_PNCP = `(
  data_abertura_proposta IS NULL
  OR data_abertura_proposta <= now()
)`;

// Sem prazo, só o que não tem disputa (credenciamento...).
const TEM_PRAZO_SE_TEM_DISPUTA = `(
  data_encerramento_proposta IS NOT NULL
  OR modalidade_id IS NULL
  OR modalidade_id NOT IN (${elegibilidade.MODALIDADES_COM_DISPUTA.join(", ")})
)`;

// Prazo impossível para a modalidade: a data está errada.
const PRAZO_PLAUSIVEL = `NOT (
  modalidade_id IN (${elegibilidade.MODALIDADES_COM_DISPUTA.join(", ")})
  AND data_abertura_proposta IS NOT NULL
  AND data_encerramento_proposta
    >= data_abertura_proposta + interval '${elegibilidade.MESES_DE_PRAZO_IMPOSSIVEL} months'
)`;

// No pregão do Compras.gov.br: aviso de revogação, pré-análise ou aviso
// novo depois da última atualização do prazo.
const SEM_AVISO_DO_COMPRAS_GOV = `NOT (
  ${NO_ESCOPO_DO_COMPRAS_GOV}
  AND (
    ${semAcentosEmSql("objeto_compra")} || ' ' || ${semAcentosEmSql("informacao_complementar")}
      ~ '${elegibilidade.PRE_ANALISE.source}'
    OR EXISTS (
      SELECT 1 FROM arquivos
      WHERE arquivos.edital_id = editais.id
        AND (
          ${semAcentosEmSql("arquivos.titulo")} ~ '${avisoDoTipo(["revogacao"])}'
          OR (
            ${semAcentosEmSql("arquivos.titulo")} ~ '${avisoDoTipo(["suspensao", "alteracao"])}'
            AND (
              editais.data_atualizacao IS NULL
              OR arquivos.data_publicacao_pncp > editais.data_atualizacao
            )
          )
        )
    )
  )
)`;

const PRAZOS_E_AVISOS_DO_PNCP = `(
  ${JA_ABRIU_NO_PNCP}
  AND ${TEM_PRAZO_SE_TEM_DISPUTA}
  AND ${PRAZO_PLAUSIVEL}
  AND ${SEM_AVISO_DO_COMPRAS_GOV}
)`;

const ABERTA_SEGUNDO_A_ORIGEM = `${FASE_NA_ORIGEM} IS NOT DISTINCT FROM 'aberta'`;

const CONDICAO_SEM_IMPEDIMENTO = `(
  ${FATOS_DO_PNCP}
  AND ${NADA_FECHOU_NA_ORIGEM}
  AND (${ABERTA_SEGUNDO_A_ORIGEM} OR ${PRAZOS_E_AVISOS_DO_PNCP})
)`;

// Por que um edital com prazo aberto ficou fora do feed: o primeiro motivo
// da lista, na ordem do filtro. Cada entrada é [motivo, SQL verdadeiro
// quando esse motivo tira o edital]. O que não cai em nenhum está no feed.
// Um fragmento que dá NULL também tira o edital (o WHERE descarta NULL),
// por isso o coalesce.
function naoPassa(fragmento) {
  return `NOT coalesce(${fragmento}, false)`;
}

function naoPassaSemOrigemAberta(fragmento) {
  return `(NOT (${ABERTA_SEGUNDO_A_ORIGEM}) AND ${naoPassa(fragmento)})`;
}

const MOTIVOS_DE_EXCLUSAO = [
  ["sem_conferencia_recente", naoPassa(CONDICAO_DE_ABERTO)],
  ["ato_da_compra", naoPassa(SEM_ATO_DA_COMPRA)],
  ["situacao_da_compra", naoPassa(SITUACAO_QUE_ACEITA)],
  ["item_com_resultado", naoPassa(SEM_ITEM_COM_RESULTADO)],
  ["sem_item_em_andamento", naoPassa(ALGUM_ITEM_EM_ANDAMENTO)],
  ["fechou_na_origem", naoPassa(NADA_FECHOU_NA_ORIGEM)],
  ["ainda_nao_abriu", naoPassaSemOrigemAberta(JA_ABRIU_NO_PNCP)],
  ["sem_prazo", naoPassaSemOrigemAberta(TEM_PRAZO_SE_TEM_DISPUTA)],
  ["prazo_implausivel", naoPassaSemOrigemAberta(PRAZO_PLAUSIVEL)],
  ["aviso_compras_gov", naoPassaSemOrigemAberta(SEM_AVISO_DO_COMPRAS_GOV)],
];

// O universo das exclusões: o que ainda aceitaria proposta pelo prazo do
// PNCP ou pela origem. Tudo o que o feed mostra está aqui dentro.
const PRAZO_ABERTO_EM_ALGUMA_FONTE = `(
  ${ABERTA_NA_ORIGEM}
  OR data_encerramento_proposta IS NULL
  OR data_encerramento_proposta >= now()
)`;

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

// O que models/elegibilidade.js confere, além do resumo e dos links; não vai
// na resposta.
const COLUNAS_DA_ELEGIBILIDADE = [
  "situacao_compra_id",
  "data_abertura_proposta",
  "data_atualizacao",
  // A confirmação na origem perde a validade se o PNCP republicar depois.
  "data_atualizacao_global",
  "informacao_complementar",
];

// Quantos itens que bateram com a palavra vão junto de cada edital.
const ITENS_ENCONTRADOS_POR_EDITAL = 3;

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
          ${[...COLUNAS_DO_RESUMO, ...COLUNAS_DOS_LINKS, ...COLUNAS_DA_ELEGIBILIDADE, "detalhes_coletados_em"].join(", ")},
          ${CONTAGEM_DOS_ITENS},
          ${ORIGEM_PARA_A_ELEGIBILIDADE},
          ${ATO_DA_COMPRA}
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
        coalesce(encontrados.itens, '[]'::jsonb) AS itens_encontrados,
        coalesce(avisos.avisos, '[]'::jsonb) AS avisos
      FROM pagina
      LEFT JOIN LATERAL (
        -- Os avisos que a elegibilidade lê: só no pregão eletrônico, o
        -- escopo dela.
        SELECT jsonb_agg(
          jsonb_build_object(
            'titulo', arquivos.titulo,
            'url', arquivos.url,
            'data_publicacao_pncp', arquivos.data_publicacao_pncp
          )
          ORDER BY arquivos.sequencial_documento
        ) AS avisos
        FROM arquivos
        WHERE arquivos.edital_id = pagina.id
          AND pagina.modalidade_id = 6
      ) AS avisos ON true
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
      arquivo.TIPOS_DO_ARQUIVO_PRINCIPAL,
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
        data_encerramento_proposta: prazoQueVale(linha),
        ...edital.links(linha),
        arquivo_principal: linha.arquivo_principal,
        detalhes_coletados_em: linha.detalhes_coletados_em,
        itens_encontrados: itens.slice(0, ITENS_ENCONTRADOS_POR_EDITAL),
        total_itens_encontrados: itens.length,
        // A decisão vem com o motivo e a fonte; null quando nada no PNCP
        // impede uma proposta nova.
        elegibilidade: decisaoDeElegibilidade(linha),
      };
    }),
  };
}

// Busca os editais abertos que passam pelos filtros (já validados). Ver
// buscarOnde.
function buscar(filtros = {}, paginacao) {
  const { condicoes, valores } = montarCondicoes(filtros);

  return buscarOnde(
    {
      condicoes: [...condicoes, CONDICAO_SEM_IMPEDIMENTO],
      valores,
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

  return buscarOnde(
    {
      ...montada,
      condicoes: [...montada.condicoes, CONDICAO_SEM_IMPEDIMENTO],
    },
    paginacao,
  );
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
        editais.resumo, editais.numero_controle_pncp,
        -- O que a elegibilidade (models/elegibilidade.js) confere. O texto
        -- e os avisos só dos pregões, a modalidade do escopo dela; os itens
        -- com resultado (a disputa já aconteceu), de qualquer edital.
        editais.modalidade_id, editais.link_sistema_origem,
        editais.situacao_compra_id, editais.data_atualizacao,
        editais.data_atualizacao_global, editais.data_abertura_proposta,
        editais.orgao_cnpj, editais.ano_compra, editais.sequencial_compra,
        ${CONTAGEM_DOS_ITENS},
        ${ORIGEM_PARA_A_ELEGIBILIDADE},
        ${ATO_DA_COMPRA},
        CASE WHEN editais.modalidade_id = 6
          THEN editais.informacao_complementar END AS informacao_complementar,
        CASE WHEN editais.modalidade_id = 6 THEN coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'titulo', titulo, 'url', url,
              'data_publicacao_pncp', data_publicacao_pncp
            )
            ORDER BY sequencial_documento
          )
          FROM arquivos WHERE arquivos.edital_id = editais.id
        ), '[]'::jsonb) ELSE '[]'::jsonb END AS avisos,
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

// O que models/elegibilidade.js precisa para um edital, mesmo fora da busca.
// Devolve a decisão, ou null se o id não existir.
async function elegibilidadeDoEdital(id) {
  const resultado = await database.query({
    text: `
      SELECT
        editais.modalidade_id, editais.link_sistema_origem,
        editais.situacao_compra_id, editais.data_atualizacao,
        editais.data_atualizacao_global,
        editais.data_abertura_proposta, editais.data_encerramento_proposta,
        editais.orgao_cnpj, editais.ano_compra, editais.sequencial_compra,
        editais.objeto_compra,
        CASE WHEN editais.modalidade_id = 6
          THEN editais.informacao_complementar END AS informacao_complementar,
        ${CONTAGEM_DOS_ITENS},
        ${ORIGEM_PARA_A_ELEGIBILIDADE},
        ${ATO_DA_COMPRA},
        CASE WHEN editais.modalidade_id = 6 THEN coalesce((
          SELECT jsonb_agg(
            jsonb_build_object(
              'titulo', titulo, 'url', url,
              'data_publicacao_pncp', data_publicacao_pncp
            )
            ORDER BY sequencial_documento
          )
          FROM arquivos WHERE arquivos.edital_id = editais.id
        ), '[]'::jsonb) ELSE '[]'::jsonb END AS avisos
      FROM editais
      WHERE editais.id = $1;
    `,
    values: [id],
  });

  if (resultado.rowCount === 0) return null;

  const [linha] = resultado.rows;
  const decisao = decisaoDeElegibilidade(linha);
  const naOrigem = origemParaAElegibilidade(linha);

  return {
    decisao,
    origem: {
      estado: naOrigem.estado,
      descricao: elegibilidade.descreverOrigem(naOrigem),
      fonte: naOrigem.fonte,
      confirmadoEm: naOrigem.confirmadoEm,
      motivo: naOrigem.motivo,
    },
    dataEncerramentoProposta: prazoQueVale(linha),
  };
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
exports.HORAS_DE_GARANTIA = HORAS_DE_GARANTIA;
exports.MOTIVOS_DE_EXCLUSAO = MOTIVOS_DE_EXCLUSAO;
exports.PRAZO_ABERTO_EM_ALGUMA_FONTE = PRAZO_ABERTO_EM_ALGUMA_FONTE;
exports.VALIDA_NA_ORIGEM = VALIDA_NA_ORIGEM;
exports.LIMITE_DE_CANDIDATOS = LIMITE_DE_CANDIDATOS;
exports.candidatosParaEmpresa = candidatosParaEmpresa;
exports.temEditaisAbertosConferidos = temEditaisAbertosConferidos;
exports.buscarPorIds = buscarPorIds;
exports.elegibilidadeDoEdital = elegibilidadeDoEdital;
exports.FILTROS_ACEITOS = FILTROS_ACEITOS;
exports.validar = validar;
exports.consultaDosItens = consultaDosItens;
exports.buscar = buscar;
exports.origemParaAElegibilidade = origemParaAElegibilidade;
exports.buscarParaEmpresa = buscarParaEmpresa;
