const database = require("../infra/database.js");
const pncp = require("../infra/pncp.js");
const arquivoPrincipal = require("./arquivo-principal.js");
const catalogo = require("./catalogo.js");
const ramo = require("./ramo.js");

// Campos simples: saem do item do PNCP com o mesmo nome.
const CAMPOS_DIRETOS = [
  "numeroControlePNCP",
  "numeroCompra",
  "anoCompra",
  "sequencialCompra",
  "processo",
  "objetoCompra",
  "informacaoComplementar",
  "srp",
  "valorTotalEstimado",
  "valorTotalHomologado",
  "modalidadeId",
  "modalidadeNome",
  "modoDisputaId",
  "modoDisputaNome",
  "tipoInstrumentoConvocatorioCodigo",
  "tipoInstrumentoConvocatorioNome",
  "situacaoCompraId",
  "situacaoCompraNome",
  "dataAberturaProposta",
  "dataEncerramentoProposta",
  "dataPublicacaoPncp",
  "dataInclusao",
  "dataAtualizacao",
  "dataAtualizacaoGlobal",
  "linkSistemaOrigem",
  "linkProcessoEletronico",
  "justificativaPresencial",
  "emendaParlamentar",
  "usuarioNome",
];

// Objetos aninhados: cada um é achatado em campos com prefixo.
// { objetoNoPncp: { campoNoPncp: campoNoEdital } }
const CAMPOS_ANINHADOS = {
  orgaoEntidade: {
    cnpj: "orgaoCnpj",
    razaoSocial: "orgaoRazaoSocial",
    poderId: "orgaoPoderId",
    esferaId: "orgaoEsferaId",
  },
  unidadeOrgao: {
    codigoUnidade: "unidadeCodigo",
    nomeUnidade: "unidadeNome",
    ufSigla: "unidadeUfSigla",
    ufNome: "unidadeUfNome",
    municipioNome: "unidadeMunicipioNome",
    codigoIbge: "unidadeCodigoIbge",
  },
  orgaoSubRogado: {
    cnpj: "orgaoSubRogadoCnpj",
    razaoSocial: "orgaoSubRogadoRazaoSocial",
    poderId: "orgaoSubRogadoPoderId",
    esferaId: "orgaoSubRogadoEsferaId",
  },
  unidadeSubRogada: {
    codigoUnidade: "unidadeSubRogadaCodigo",
    nomeUnidade: "unidadeSubRogadaNome",
    ufSigla: "unidadeSubRogadaUfSigla",
    ufNome: "unidadeSubRogadaUfNome",
    municipioNome: "unidadeSubRogadaMunicipioNome",
    codigoIbge: "unidadeSubRogadaCodigoIbge",
  },
  amparoLegal: {
    codigo: "amparoLegalCodigo",
    nome: "amparoLegalNome",
    descricao: "amparoLegalDescricao",
  },
};

const CAMPOS_DE_VALOR = ["valorTotalEstimado", "valorTotalHomologado"];

// Campos do item do PNCP que usamos (ver docs/pncp-itens-e-arquivos.md).
const CAMPOS_DO_ITEM = [
  "numeroItem",
  "descricao",
  "quantidade",
  "valorUnitarioEstimado",
  "valorTotal",
  "unidadeMedida",
  "materialOuServico",
  "orcamentoSigiloso",
  "tipoBeneficio",
  "tipoBeneficioNome",
  "catalogoCodigoItem",
  "ncmNbsCodigo",
];

const CAMPOS_DE_VALOR_DO_ITEM = ["valorUnitarioEstimado", "valorTotal"];

const TIPOS_DAS_COLUNAS_DOS_ITENS = {
  numero_item: "integer",
  descricao: "text",
  quantidade: "numeric",
  valor_unitario_estimado: "numeric",
  valor_total: "numeric",
  unidade_medida: "text",
  material_ou_servico: "text",
  orcamento_sigiloso: "boolean",
  tipo_beneficio: "integer",
  tipo_beneficio_nome: "text",
  catalogo_codigo_item: "text",
  ncm_nbs_codigo: "text",
};

// Campos do arquivo do PNCP que usamos (ver docs/pncp-itens-e-arquivos.md).
const CAMPOS_DO_ARQUIVO = [
  "sequencialDocumento",
  "titulo",
  "tipoDocumentoId",
  "tipoDocumentoNome",
  "url",
  "dataPublicacaoPncp",
];

const TIPOS_DAS_COLUNAS_DOS_ARQUIVOS = {
  sequencial_documento: "integer",
  titulo: "text",
  tipo_documento_id: "integer",
  tipo_documento_nome: "text",
  url: "text",
  data_publicacao_pncp: "timestamptz",
};

// O Postgres recusa textos de busca grandes demais: um edital com centenas de
// itens fica com o começo da lista.
const LIMITE_DE_CARACTERES_DA_BUSCA = 500_000;

// numeroControlePNCP -> numero_controle_pncp
function nomeDaColuna(campo) {
  return campo.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

// O PNCP manda 0 quando o valor é sigiloso ou não foi informado.
function limparValor(valor) {
  return valor === 0 ? null : valor;
}

const CAMPOS_DE_LINK = ["linkSistemaOrigem", "linkProcessoEletronico"];

function limparLink(link) {
  if (typeof link !== "string") return link;

  return link.trim() === "" ? null : link.trim();
}

// O PNCP às vezes manda o título com aspas dentro do texto: "\"edital.pdf\"".
function tirarAspas(titulo) {
  if (typeof titulo !== "string") return titulo;

  return titulo.replace(/^"(.*)"$/, "$1");
}

const CAMPOS_DE_DATA = [
  "dataAberturaProposta",
  "dataEncerramentoProposta",
  "dataPublicacaoPncp",
  "dataInclusao",
  "dataAtualizacao",
  "dataAtualizacaoGlobal",
];

// Brasília não tem horário de verão desde 2019, antes de o PNCP existir.
const FUSO_DE_BRASILIA = "-03:00";

const DATA_SEM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/;

// O PNCP manda as datas no horário de Brasília, mas sem o fuso
// ("2026-11-24T16:00:00"). Deixamos o fuso explícito para a data não ser
// lida como UTC nem como horário do servidor.
function colocarFusoDeBrasilia(data) {
  if (typeof data !== "string" || !DATA_SEM_FUSO.test(data)) return data;

  return data + FUSO_DE_BRASILIA;
}

// Converte um item cru do PNCP em um edital plano. Todo campo sempre existe
// no resultado: o que o PNCP não mandar vira null.
function converter(itemPncp) {
  const edital = {};

  for (const campo of CAMPOS_DIRETOS) {
    edital[campo] = itemPncp[campo] ?? null;
  }

  for (const [objeto, campos] of Object.entries(CAMPOS_ANINHADOS)) {
    const aninhado = itemPncp[objeto] ?? {};

    for (const [campoPncp, campoEdital] of Object.entries(campos)) {
      edital[campoEdital] = aninhado[campoPncp] ?? null;
    }
  }

  edital.fontesOrcamentarias = itemPncp.fontesOrcamentarias ?? [];

  for (const campo of CAMPOS_DE_VALOR) {
    edital[campo] = limparValor(edital[campo]);
  }

  for (const campo of CAMPOS_DE_LINK) {
    edital[campo] = limparLink(edital[campo]);
  }

  for (const campo of CAMPOS_DE_DATA) {
    edital[campo] = colocarFusoDeBrasilia(edital[campo]);
  }

  return edital;
}

function converterItem(itemPncp) {
  const item = {};

  for (const campo of CAMPOS_DO_ITEM) {
    item[campo] = itemPncp[campo] ?? null;
  }

  for (const campo of CAMPOS_DE_VALOR_DO_ITEM) {
    item[campo] = limparValor(item[campo]);
  }

  return item;
}

function converterArquivo(arquivoPncp) {
  const arquivo = {};

  for (const campo of CAMPOS_DO_ARQUIVO) {
    arquivo[campo] = arquivoPncp[campo] ?? null;
  }

  arquivo.titulo = tirarAspas(arquivo.titulo);
  arquivo.dataPublicacaoPncp = colocarFusoDeBrasilia(
    arquivo.dataPublicacaoPncp,
  );

  return arquivo;
}

const FORMATO_DO_DIA_EM_BRASILIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
});

function diaEmBrasilia(data) {
  return FORMATO_DO_DIA_EM_BRASILIA.format(data);
}

// Diz como está o prazo de envio de propostas do edital:
// - "sem_prazo": o PNCP não informou data de encerramento.
// - "encerrado": o prazo já passou.
// - "fecha_hoje": o prazo é hoje (dia de Brasília) e ainda não passou.
//   O instante exato do prazo ainda conta como "fecha_hoje".
// - "aberto": o prazo é de amanhã em diante.
function situacaoDoPrazo(edital, agora = new Date()) {
  if (!edital.dataEncerramentoProposta) return "sem_prazo";

  const prazo = new Date(edital.dataEncerramentoProposta);

  if (prazo < agora) return "encerrado";
  if (diaEmBrasilia(prazo) === diaEmBrasilia(agora)) return "fecha_hoje";

  return "aberto";
}

// Só o edital com prazo vencido deixa de estar aberto: edital sem prazo
// continua disponível.
function estaAberto(edital, agora = new Date()) {
  return situacaoDoPrazo(edital, agora) !== "encerrado";
}

// As colunas jsonb vão como texto JSON: sem isso o pg mandaria um array do
// JavaScript como array do Postgres, que não é JSON válido.
const COLUNAS_JSON = ["fontes_orcamentarias", "emenda_parlamentar"];

function valorDaColuna(coluna, valor) {
  if (valor === null || !COLUNAS_JSON.includes(coluna)) return valor;

  return JSON.stringify(valor);
}

function montarTextoDeBusca(objetoCompra, descricoes = []) {
  let texto = objetoCompra ?? "";

  for (const descricao of descricoes) {
    if (typeof descricao !== "string" || descricao === "") continue;
    if (texto.length >= LIMITE_DE_CARACTERES_DA_BUSCA) break;

    texto = texto === "" ? descricao : `${texto} ${descricao}`;
  }

  return texto.slice(0, LIMITE_DE_CARACTERES_DA_BUSCA);
}

// O PNCP acabou de mandar o edital: ele está conferido agora e, se tinha
// sumido da listagem de abertos, voltou.
async function conferirPorIdNaTransacao(tx, editalId) {
  await tx.query({
    text: `
      INSERT INTO conferencias (edital_id, conferido_em)
      VALUES ($1, now())
      ON CONFLICT (edital_id) DO UPDATE
      SET conferido_em = EXCLUDED.conferido_em,
          sumiu_da_listagem_em = NULL;
    `,
    values: [editalId],
  });
}

async function gravarCabecalhoNaTransacao(tx, itemPncp) {
  const edital = converter(itemPncp);

  const colunas = [];
  const valores = [];

  for (const [campo, valor] of Object.entries(edital)) {
    const coluna = nomeDaColuna(campo);

    colunas.push(coluna);
    valores.push(valorDaColuna(coluna, valor));
  }

  colunas.push("dados_pncp");
  valores.push(JSON.stringify(itemPncp));

  const posicoes = colunas.map((_, indice) => `$${indice + 1}`);
  const atualizacoes = colunas.map(
    (coluna) => `${coluna} = EXCLUDED.${coluna}`,
  );

  // Tudo em um comando só, para dois salvamentos simultâneos do mesmo edital
  // não criarem duas linhas. O xmax é 0 apenas em linha recém-inserida, e o
  // comando não devolve linha quando o WHERE barra a atualização: só a
  // versão mais nova do PNCP sobrescreve a do banco.
  const resultado = await tx.query({
    text: `
      INSERT INTO editais (${colunas.join(", ")})
      VALUES (${posicoes.join(", ")})
      ON CONFLICT (numero_controle_pncp) DO UPDATE
      SET ${atualizacoes.join(", ")},
          atualizado_em = now(),
          -- O edital mudou: os itens e arquivos precisam ser buscados de novo.
          detalhes_coletados_em = NULL,
          arquivos_coletados_em = NULL
      WHERE (editais.data_atualizacao_global IS NULL
          AND EXCLUDED.data_atualizacao_global IS NOT NULL)
        OR EXCLUDED.data_atualizacao_global > editais.data_atualizacao_global
      RETURNING id, objeto_compra, (xmax = 0) AS novo;
    `,
    values: valores,
  });

  if (resultado.rowCount > 0) {
    const linha = resultado.rows[0];

    await conferirPorIdNaTransacao(tx, linha.id);

    return {
      id: linha.id,
      objetoCompra: linha.objeto_compra,
      resultado: linha.novo ? "novo" : "atualizado",
    };
  }

  const existente = await tx.query({
    text: `
      SELECT
        id,
        objeto_compra,
        data_atualizacao_global IS NOT NULL
          AND ($2::timestamptz IS NULL OR data_atualizacao_global > $2::timestamptz)
          AS mais_novo
      FROM editais
      WHERE numero_controle_pncp = $1;
    `,
    values: [edital.numeroControlePNCP, edital.dataAtualizacaoGlobal],
  });

  const linha = existente.rows[0];

  await conferirPorIdNaTransacao(tx, linha.id);

  return {
    id: linha.id,
    objetoCompra: linha.objeto_compra,
    resultado: linha.mais_novo ? "obsoleto" : "inalterado",
  };
}

// Deixa uma tabela de detalhes do edital ("itens" ou "arquivos") igual à
// lista que o PNCP mandou, dentro da transação do agregado: cria novos,
// atualiza os que já existiam e apaga os que não vieram mais.
async function substituirRegistrosNaTransacao(
  tx,
  { tabela, chave, tipos, editalId, registros },
) {
  // Se o PNCP repetir um registro, vale o último: o Postgres não aceita
  // gravar a mesma linha duas vezes no mesmo comando.
  const porChave = new Map();

  for (const { convertido, bruto } of registros) {
    const linha = { dados_pncp: bruto };

    for (const [campo, valor] of Object.entries(convertido)) {
      linha[nomeDaColuna(campo)] = valor;
    }

    porChave.set(linha[chave], linha);
  }

  const linhas = [...porChave.values()];
  const colunas = [...Object.keys(tipos), "dados_pncp"];
  const definicoes = [
    ...Object.entries(tipos).map(([coluna, tipo]) => `${coluna} ${tipo}`),
    "dados_pncp jsonb",
  ];
  const atualizacoes = colunas
    .filter((coluna) => coluna !== chave)
    .map((coluna) => `${coluna} = EXCLUDED.${coluna}`);

  const resultado = await tx.query({
    text: `
      WITH recebidos AS (
        SELECT *
        FROM jsonb_to_recordset($2::jsonb) AS recebido(${definicoes.join(", ")})
      ),
      gravados AS (
        INSERT INTO ${tabela} (edital_id, ${colunas.join(", ")})
        SELECT $1::uuid, ${colunas.map((coluna) => `recebidos.${coluna}`).join(", ")}
        FROM recebidos
        ON CONFLICT (edital_id, ${chave}) DO UPDATE
        SET ${atualizacoes.join(", ")}, atualizado_em = now()
        RETURNING 1
      ),
      apagados AS (
        DELETE FROM ${tabela}
        WHERE ${tabela}.edital_id = $1::uuid
          AND ${tabela}.${chave} NOT IN (SELECT ${chave} FROM recebidos)
        RETURNING 1
      )
      SELECT
        (SELECT count(*)::int FROM gravados) AS gravados,
        (SELECT count(*)::int FROM apagados) AS apagados;
    `,
    values: [editalId, JSON.stringify(linhas)],
  });

  return { gravados: resultado.rows[0].gravados, linhas };
}

async function substituirItensNaTransacao(tx, editalId, itensPncp) {
  const { gravados, linhas } = await substituirRegistrosNaTransacao(tx, {
    tabela: "itens",
    chave: "numero_item",
    tipos: TIPOS_DAS_COLUNAS_DOS_ITENS,
    editalId,
    registros: itensPncp.map((bruto) => ({
      convertido: converterItem(bruto),
      bruto,
    })),
  });

  return {
    gravados,
    descricoes: linhas
      .map((linha) => linha.descricao)
      .filter((descricao) => typeof descricao === "string"),
  };
}

async function substituirArquivosNaTransacao(tx, editalId, arquivosPncp) {
  const { gravados } = await substituirRegistrosNaTransacao(tx, {
    tabela: "arquivos",
    chave: "sequencial_documento",
    tipos: TIPOS_DAS_COLUNAS_DOS_ARQUIVOS,
    editalId,
    registros: arquivosPncp.map((bruto) => ({
      convertido: converterArquivo(bruto),
      bruto,
    })),
  });

  return gravados;
}

async function descricoesDosItensNoBancoNaTransacao(tx, editalId) {
  const resultado = await tx.query({
    text: `
      SELECT descricao
      FROM itens
      WHERE edital_id = $1 AND descricao IS NOT NULL
      ORDER BY numero_item;
    `,
    values: [editalId],
  });

  return resultado.rows.map((linha) => linha.descricao);
}

// Atualiza ramos (classificados em memória ou explícitos), índice textual
// (uma única chamada a to_tsvector) e, opcionalmente, os carimbos de detalhes
// e arquivos coletados.
async function atualizarRamosEBuscaNaTransacao(
  tx,
  {
    editalId,
    objetoCompra,
    descricoes = [],
    ramos,
    detalhesColetados,
    arquivosColetados,
  },
) {
  const ramosFinais =
    ramos !== undefined
      ? ramos
      : ramo.classificar({ objeto: objetoCompra, itens: descricoes });

  const clausulaDetalhes =
    detalhesColetados === true
      ? ", detalhes_coletados_em = now()"
      : detalhesColetados === false
        ? ", detalhes_coletados_em = NULL"
        : "";

  const clausulaArquivos =
    arquivosColetados === true
      ? ", arquivos_coletados_em = now()"
      : arquivosColetados === false
        ? ", arquivos_coletados_em = NULL"
        : "";

  await tx.query({
    text: `
      UPDATE editais
      SET ramos = $2,
          busca = to_tsvector(
            'portuguese',
            texto_para_busca(left($3, ${LIMITE_DE_CARACTERES_DA_BUSCA}))
          )${clausulaDetalhes}${clausulaArquivos}
      WHERE id = $1;
    `,
    values: [
      editalId,
      ramosFinais,
      montarTextoDeBusca(objetoCompra, descricoes),
    ],
  });

  return ramosFinais;
}

// Salva o cabeçalho de um item cru do PNCP em transação: grava/atualiza
// editais, renova conferência, classifica ramos em memória (mantendo-os
// sincronizados com itens já existentes em atualizações de cabeçalho) e
// calcula a busca textual uma única vez quando houve criação ou atualização.
// Devolve: "novo" | "atualizado" | "inalterado" | "obsoleto".
async function salvar(itemPncp) {
  return database.transacao(async (tx) => {
    const { id, objetoCompra, resultado } = await gravarCabecalhoNaTransacao(
      tx,
      itemPncp,
    );

    if (resultado === "inalterado" || resultado === "obsoleto") {
      return resultado;
    }

    const descricoes =
      resultado === "atualizado"
        ? await descricoesDosItensNoBancoNaTransacao(tx, id)
        : [];

    await atualizarRamosEBuscaNaTransacao(tx, {
      editalId: id,
      objetoCompra,
      descricoes,
    });

    return resultado;
  });
}

// Hidrata os detalhes do agregado em uma única transação:
// - com `itens` e `arquivos`: substitui ambos, classifica ramos em memória,
//   atualiza busca textual uma única vez e marca detalhes_coletados_em e
//   arquivos_coletados_em;
// - só `itens` (arquivos adiados na Onda 2): substitui itens, classifica ramos
//   em memória, atualiza busca textual e marca detalhes_coletados_em sem
//   marcar arquivos_coletados_em;
// - só `arquivos` (hidratação sob demanda de arquivos adiados): substitui
//   arquivos e marca arquivos_coletados_em preservando itens, ramos e busca.
async function hidratarDetalhes(numeroControlePncp, { itens, arquivos } = {}) {
  const hidratarItens = itens !== undefined || arquivos === undefined;
  const hidratarArquivos = arquivos !== undefined || itens === undefined;

  return database.transacao(async (tx) => {
    const encontrado = await tx.query({
      text: `
        SELECT id, objeto_compra, ramos
        FROM editais
        WHERE numero_controle_pncp = $1
        FOR UPDATE;
      `,
      values: [numeroControlePncp],
    });

    if (encontrado.rowCount === 0) {
      throw new Error(`Edital não encontrado: ${numeroControlePncp}`);
    }

    const {
      id: editalId,
      objeto_compra: objetoCompra,
      ramos: ramosAtuais,
    } = encontrado.rows[0];

    let itensSalvos = 0;
    let descricoes = [];

    if (hidratarItens) {
      const resultadoItens = await substituirItensNaTransacao(
        tx,
        editalId,
        itens ?? [],
      );
      itensSalvos = resultadoItens.gravados;
      descricoes = resultadoItens.descricoes;
    }

    let arquivosSalvos = 0;

    if (hidratarArquivos) {
      arquivosSalvos = await substituirArquivosNaTransacao(
        tx,
        editalId,
        arquivos ?? [],
      );
    }

    if (!hidratarItens) {
      await tx.query({
        text: "UPDATE editais SET arquivos_coletados_em = now() WHERE id = $1;",
        values: [editalId],
      });

      return {
        itens: 0,
        arquivos: arquivosSalvos,
        ramos: ramosAtuais ?? [],
      };
    }

    const ramos = await atualizarRamosEBuscaNaTransacao(tx, {
      editalId,
      objetoCompra,
      descricoes,
      detalhesColetados: true,
      arquivosColetados: hidratarArquivos ? true : undefined,
    });

    return { itens: itensSalvos, arquivos: arquivosSalvos, ramos };
  });
}

// Semente coesa do agregado para preparar cenários completos em transação
// única (cabeçalho, conferência, itens, arquivos, ramos em memória ou
// explícitos, busca textual única e carimbos de detalhes/arquivos coletados).
async function semear(
  itemPncp,
  { itens, arquivos, ramos, detalhesColetados, arquivosColetados } = {},
) {
  return database.transacao(async (tx) => {
    const { id, objetoCompra, resultado } = await gravarCabecalhoNaTransacao(
      tx,
      itemPncp,
    );

    let itensSalvos = 0;
    let descricoes;

    if (itens !== undefined) {
      const resultadoItens = await substituirItensNaTransacao(tx, id, itens);
      itensSalvos = resultadoItens.gravados;
      descricoes = resultadoItens.descricoes;
    } else if (resultado === "novo") {
      descricoes = [];
    } else {
      descricoes = await descricoesDosItensNoBancoNaTransacao(tx, id);
    }

    let arquivosSalvos = 0;

    if (arquivos !== undefined) {
      arquivosSalvos = await substituirArquivosNaTransacao(tx, id, arquivos);
    }

    const temDetalhes = itens !== undefined || arquivos !== undefined;
    const ramosFinais = await atualizarRamosEBuscaNaTransacao(tx, {
      editalId: id,
      objetoCompra,
      descricoes,
      ramos,
      detalhesColetados: detalhesColetados ?? (temDetalhes ? true : undefined),
      arquivosColetados:
        arquivosColetados ??
        (arquivos !== undefined || detalhesColetados === true
          ? true
          : undefined),
    });

    return {
      id,
      numeroControlePNCP: itemPncp.numeroControlePNCP ?? null,
      resultado,
      itens: itensSalvos,
      arquivos: arquivosSalvos,
      ramos: ramosFinais,
    };
  });
}

// Os arquivos do edital ({ titulo, url }), na ordem canônica de
// models/arquivo-principal.js (tipo do documento, prioridade do título,
// data de publicação mais recente e maior sequencial); até `limite`.
async function arquivosCandidatos(editalId, limite) {
  const resultado = await database.query({
    text: `
      SELECT titulo, url
      FROM arquivos
      WHERE edital_id = $1
      ORDER BY ${arquivoPrincipal.ordenacaoSql("arquivos")}
      LIMIT $2;
    `,
    values: [editalId, limite ?? null],
  });

  return resultado.rows;
}

// Quantos editais abertos (como contarAbertos) foram conferidos no PNCP nas
// últimas `horas`: os que a busca pode mostrar com garantia.
async function contarComGarantia(horas) {
  const resultado = await database.query({
    text: `
      SELECT count(*)::int AS total
      FROM editais
      WHERE (data_encerramento_proposta IS NULL
          OR data_encerramento_proposta >= now())
        AND EXISTS (
          SELECT 1 FROM conferencias
          WHERE conferencias.edital_id = editais.id
            AND conferencias.conferido_em >= now() - make_interval(hours => $1)
        );
    `,
    values: [horas],
  });

  return resultado.rows[0].total;
}

// Quantos editais salvos ainda aceitam proposta. Segue a regra de estaAberto:
// edital sem prazo conta como aberto.
async function contarAbertos() {
  const resultado = await database.query(`
    SELECT count(*)::int AS total
    FROM editais
    WHERE data_encerramento_proposta IS NULL
       OR data_encerramento_proposta >= now();
  `);

  return resultado.rows[0].total;
}

// Dos editais informados (pelo numeroControlePNCP), devolve os que ainda
// estão sem itens e arquivos: os novos, os atualizados e os que deram erro na
// última tentativa. Já devolve o que o PNCP pede para buscá-los.
async function pendentesDeDetalhes(numerosDeControle) {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp, orgao_cnpj, ano_compra, sequencial_compra
      FROM editais
      WHERE numero_controle_pncp = ANY($1)
        AND detalhes_coletados_em IS NULL
      ORDER BY criado_em, numero_controle_pncp;
    `,
    values: [numerosDeControle],
  });

  return resultado.rows.map((linha) => ({
    numeroControlePNCP: linha.numero_controle_pncp,
    contratacao: {
      cnpj: linha.orgao_cnpj,
      ano: linha.ano_compra,
      sequencial: linha.sequencial_compra,
    },
  }));
}

// Dos editais informados (pelo numeroControlePNCP), devolve um Set com os que
// já estão no banco.
async function existentes(numerosDeControle) {
  const resultado = await database.query({
    text: `
      SELECT numero_controle_pncp
      FROM editais
      WHERE numero_controle_pncp = ANY($1);
    `,
    values: [numerosDeControle],
  });

  return new Set(resultado.rows.map((linha) => linha.numero_controle_pncp));
}

function hidratacaoSobDemandaAtiva() {
  const explicita = process.env.SHOYU_PNCP_SOB_DEMANDA;

  if (explicita === "1" || explicita === "true") return true;
  if (explicita === "0" || explicita === "false") return false;

  // Em modo de teste (dev:teste e Jest), mantém o detalhe offline por padrão
  // para nunca fazer chamadas reais ao PNCP fora de testes que simulam fetch.
  return process.env.SHOYU_MODO_DE_TESTE !== "1";
}

// Hidrata sob demanda itens e/ou arquivos que ainda não foram coletados.
// Degrada com segurança (devolve false sem lançar) se o modo estiver offline
// ou se o PNCP falhar.
async function hidratarRegistroSobDemanda(registro, { cliente } = {}) {
  const faltaItens = registro.detalhes_coletados_em === null;
  const faltaArquivos = registro.arquivos_coletados_em === null;

  if (!faltaItens && !faltaArquivos) return false;
  if (!hidratacaoSobDemandaAtiva()) return false;

  if (
    !registro.numero_controle_pncp ||
    !registro.orgao_cnpj ||
    registro.ano_compra == null ||
    registro.sequencial_compra == null
  ) {
    return false;
  }

  const contratacao = {
    cnpj: registro.orgao_cnpj,
    ano: registro.ano_compra,
    sequencial: registro.sequencial_compra,
  };
  const clientePncp =
    cliente ?? pncp.criarCliente({ repeticoes: 0, pausaMs: 0 });

  try {
    if (faltaItens) {
      const [itensResultado, arquivosResultado] = await Promise.allSettled([
        clientePncp.buscarItens(contratacao),
        clientePncp.buscarArquivos(contratacao),
      ]);

      if (
        itensResultado.status === "rejected" ||
        arquivosResultado.status === "rejected"
      ) {
        return false;
      }

      await hidratarDetalhes(registro.numero_controle_pncp, {
        itens: itensResultado.value,
        arquivos: arquivosResultado.value,
      });

      return true;
    }

    const arquivos = await clientePncp.buscarArquivos(contratacao);

    await hidratarDetalhes(registro.numero_controle_pncp, { arquivos });

    return true;
  } catch {
    return false;
  }
}

async function hidratarSobDemanda(editalId, opcoes) {
  if (!hidratacaoSobDemandaAtiva()) return false;

  const encontrado = await database.query({
    text: `
      SELECT numero_controle_pncp, orgao_cnpj, ano_compra, sequencial_compra,
        detalhes_coletados_em, arquivos_coletados_em
      FROM editais
      WHERE id = $1;
    `,
    values: [editalId],
  });

  if (encontrado.rowCount === 0) return false;

  return hidratarRegistroSobDemanda(encontrado.rows[0], opcoes);
}

// Devolve o edital completo para mostrar: delega para a consulta coesa do
// catálogo (models/catalogo.js), sem dependência circular, e hidrata sob
// demanda itens ou arquivos adiados antes de devolver o detalhe completo.
async function buscarPorId(id, opcoes) {
  const encontrado = await catalogo.buscarPorId(id);

  if (encontrado === null) return null;

  const hidratou = await hidratarRegistroSobDemanda(encontrado, opcoes);

  return hidratou ? catalogo.buscarPorId(id) : encontrado;
}

// Editais que ainda parecem abertos no banco e precisam ser consultados de
// novo no PNCP, nesta ordem:
// 1. os que sumiram da listagem de propostas abertas numa coleta completa
//    íntegra (ver marcarSumidos), mesmo conferidos há pouco;
// 2. os que não foram conferidos nas últimas `horas` (a coleta não passou
//    por eles), do mais antigo para o mais novo, começando pelos que nunca
//    foram conferidos.
// A revalidação consulta cada um na API de consulta do PNCP.
async function candidatosARevalidacao({ limite, horas }) {
  const resultado = await database.query({
    text: `
      SELECT
        e.numero_controle_pncp AS "numeroControlePNCP",
        e.orgao_cnpj AS "orgaoCnpj",
        e.ano_compra AS "anoCompra",
        e.sequencial_compra AS "sequencialCompra",
        c.sumiu_da_listagem_em IS NOT NULL AS "sumiuDaListagem"
      FROM editais e
      LEFT JOIN conferencias c ON c.edital_id = e.id
      WHERE e.orgao_cnpj IS NOT NULL
        AND e.ano_compra IS NOT NULL
        AND e.sequencial_compra IS NOT NULL
        AND (e.data_encerramento_proposta IS NULL
          OR e.data_encerramento_proposta >= now())
        AND (
          c.sumiu_da_listagem_em IS NOT NULL
          OR c.conferido_em IS NULL
          OR c.conferido_em < now() - make_interval(hours => $2)
        )
      ORDER BY c.sumiu_da_listagem_em IS NULL, c.conferido_em ASC NULLS FIRST
      LIMIT $1;
    `,
    values: [limite, horas],
  });

  return resultado.rows;
}

// Fim de uma coleta completa íntegra (sem erro e sem interrupção): o edital
// aberto no banco que não veio nela, desde `desde` (o início da coleta),
// sumiu da listagem de propostas abertas do PNCP. Só conta o que a listagem
// deveria trazer: prazo de proposta ainda por vir e até `ate` (o dataFinal
// pedido ao PNCP). Devolve quantos sumiram.
//
// Numa coleta com página com erro ou interrompida, o sumiço pode ser só a
// página que não veio: quem chama não deve marcar nada.
async function marcarSumidos({ desde, ate }) {
  const resultado = await database.query({
    text: `
      UPDATE conferencias c
      SET sumiu_da_listagem_em = coalesce(c.sumiu_da_listagem_em, now())
      FROM editais e
      WHERE e.id = c.edital_id
        AND c.conferido_em < $1
        AND e.data_encerramento_proposta > now()
        AND e.data_encerramento_proposta
          < (to_date($2, 'YYYYMMDD') + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
    `,
    values: [desde, ate],
  });

  return resultado.rowCount;
}

// O que define se o edital aceita proposta, do jeito que está no banco
// agora: a situação no PNCP e se o prazo ainda está aberto. null se o
// edital não existe.
async function situacaoAtual(numeroControlePncp, agora = new Date()) {
  const resultado = await database.query({
    text: `
      SELECT situacao_compra_id, situacao_compra_nome, data_encerramento_proposta
      FROM editais
      WHERE numero_controle_pncp = $1;
    `,
    values: [numeroControlePncp],
  });

  const linha = resultado.rows[0];

  if (!linha) return null;

  return {
    situacaoCompraId: linha.situacao_compra_id,
    situacaoCompraNome: linha.situacao_compra_nome,
    prazo: situacaoDoPrazo(
      { dataEncerramentoProposta: linha.data_encerramento_proposta },
      agora,
    ),
  };
}

async function contarSemDetalhesColetados() {
  const resultado = await database.query(`
    SELECT count(*)::int AS total
    FROM editais
    WHERE (data_encerramento_proposta IS NULL
        OR data_encerramento_proposta >= now())
      AND detalhes_coletados_em IS NULL;
  `);

  return resultado.rows[0].total;
}

async function contarAbertosSemGarantia(horas) {
  const resultado = await database.query({
    text: `
      SELECT count(*)::int AS total
      FROM editais e
      WHERE (e.data_encerramento_proposta IS NULL
          OR e.data_encerramento_proposta >= now())
        AND NOT EXISTS (
          SELECT 1 FROM conferencias c
          WHERE c.edital_id = e.id
            AND c.conferido_em >= now() - make_interval(hours => $1)
        );
    `,
    values: [horas],
  });

  return resultado.rows[0].total;
}

exports.converter = converter;
exports.buscarPorId = buscarPorId;
exports.arquivosCandidatos = arquivosCandidatos;
exports.ehAnexoSecundario = arquivoPrincipal.ehAnexoSecundario;
exports.candidatosARevalidacao = candidatosARevalidacao;
exports.marcarSumidos = marcarSumidos;
exports.situacaoAtual = situacaoAtual;
exports.contarSemDetalhesColetados = contarSemDetalhesColetados;
exports.contarAbertosSemGarantia = contarAbertosSemGarantia;
exports.pendentesDeDetalhes = pendentesDeDetalhes;
exports.existentes = existentes;
exports.contarAbertos = contarAbertos;
exports.contarComGarantia = contarComGarantia;
exports.salvar = salvar;
exports.hidratarDetalhes = hidratarDetalhes;
exports.hidratarSobDemanda = hidratarSobDemanda;
exports.semear = semear;
exports.situacaoDoPrazo = situacaoDoPrazo;
exports.estaAberto = estaAberto;
