const database = require("../infra/database.js");
const detalhe = require("./detalhe.js");
const ramo = require("./ramo.js");
const participacao = require("./participacao.js");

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

// O PNCP manda 0 quando o valor é sigiloso ou não foi informado.
function limparValor(valor) {
  return valor === 0 ? null : valor;
}

const CAMPOS_DE_LINK = ["linkSistemaOrigem", "linkProcessoEletronico"];

function limparLink(link) {
  if (typeof link !== "string") return link;

  return link.trim() === "" ? null : link.trim();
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

// O PNCP acabou de mandar o edital: ele está conferido agora e, se tinha
// sumido da listagem de abertos, voltou.
async function conferirAgora(numeroControlePncp) {
  await database.query({
    text: `
      INSERT INTO conferencias (edital_id, conferido_em)
      SELECT id, now() FROM editais WHERE numero_controle_pncp = $1
      ON CONFLICT (edital_id) DO UPDATE
      SET conferido_em = EXCLUDED.conferido_em,
          sumiu_da_listagem_em = NULL;
    `,
    values: [numeroControlePncp],
  });
}

// O banco tem uma versão mais nova do que a que chegou? A que chegou sem
// data de atualização também é mais velha, se o banco tem uma.
async function bancoEstaMaisNovo(edital) {
  const resultado = await database.query({
    text: `
      SELECT data_atualizacao_global IS NOT NULL
        AND ($2::timestamptz IS NULL OR data_atualizacao_global > $2::timestamptz)
        AS mais_novo
      FROM editais
      WHERE numero_controle_pncp = $1;
    `,
    values: [edital.numeroControlePNCP, edital.dataAtualizacaoGlobal],
  });

  return resultado.rows[0]?.mais_novo === true;
}

// Salva um item cru do PNCP na tabela editais, sem duplicar: o edital é
// identificado pelo numeroControlePNCP. Devolve o que aconteceu:
// - "novo": o edital não existia e foi criado.
// - "atualizado": já existia e o PNCP mandou uma dataAtualizacaoGlobal mais
//   nova.
// - "inalterado": já existia com a mesma dataAtualizacaoGlobal; só a
//   conferência é renovada.
// - "obsoleto": chegou uma versão mais velha do que a do banco (página
//   repetida, listagem atrasada, lote fora de ordem). Não sobrescreve a
//   mais nova.
// Nos quatro casos o edital fica conferido agora: o PNCP acabou de mandá-lo,
// e o banco tem a versão mais nova que ele já mandou.
async function salvar(itemPncp) {
  const edital = converter(itemPncp);

  const colunas = [];
  const valores = [];

  for (const [campo, valor] of Object.entries(edital)) {
    const coluna = detalhe.nomeDaColuna(campo);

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
  const resultado = await database.query({
    text: `
      INSERT INTO editais (${colunas.join(", ")})
      VALUES (${posicoes.join(", ")})
      ON CONFLICT (numero_controle_pncp) DO UPDATE
      SET ${atualizacoes.join(", ")},
          atualizado_em = now(),
          -- O edital mudou: os itens e arquivos precisam ser buscados de novo.
          detalhes_coletados_em = NULL
      WHERE (editais.data_atualizacao_global IS NULL
          AND EXCLUDED.data_atualizacao_global IS NOT NULL)
        OR EXCLUDED.data_atualizacao_global > editais.data_atualizacao_global
      RETURNING (xmax = 0) AS novo;
    `,
    values: valores,
  });

  // O PNCP acabou de mandar o edital: ele está conferido agora (tabela
  // conferencias, ver models/filtro.js).
  await conferirAgora(edital.numeroControlePNCP);

  if (resultado.rowCount === 0) {
    return (await bancoEstaMaisNovo(edital)) ? "obsoleto" : "inalterado";
  }

  await atualizarBusca(edital.numeroControlePNCP);

  return resultado.rows[0].novo ? "novo" : "atualizado";
}

// Refaz a coluna busca do edital: as palavras do objeto e das descrições dos
// itens, na forma que a busca textual do Postgres usa. Precisa ser chamada
// sempre que o objeto ou os itens mudarem.
async function atualizarBusca(numeroControlePncp) {
  await database.query({
    text: `
      UPDATE editais
      SET busca = to_tsvector(
        'portuguese',
        -- texto_para_busca tira acentos e acerta plurais (ver a migration da
        -- busca textual).
        texto_para_busca(
          -- O Postgres recusa textos de busca grandes demais: um edital com
          -- centenas de itens fica com o começo da lista.
          left(
            coalesce(objeto_compra, '') || ' ' || coalesce(
              (
                SELECT string_agg(itens.descricao, ' ')
                FROM itens
                WHERE itens.edital_id = editais.id
              ),
              ''
            ),
            500000
          )
        )
      )
      WHERE numero_controle_pncp = $1;
    `,
    values: [numeroControlePncp],
  });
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

async function marcarDetalhesColetados(numeroControlePncp) {
  await database.query({
    text: `
      UPDATE editais
      SET detalhes_coletados_em = now()
      WHERE numero_controle_pncp = $1;
    `,
    values: [numeroControlePncp],
  });
}

const FORMATO_DE_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// O pg devolve numeric como texto, para não perder precisão. Para os valores
// em reais e as quantidades, o número do JavaScript basta.
function comNumeros(linha, colunas) {
  const convertida = { ...linha };

  for (const coluna of colunas) {
    if (convertida[coluna] !== null) {
      convertida[coluna] = Number(convertida[coluna]);
    }
  }

  return convertida;
}

// Ids de ramo -> [{ id, nome }]. Edital ainda não classificado: lista vazia.
function ramosComNome(ids) {
  return (ids ?? []).map((id) => ({ id, nome: ramo.nome(id) }));
}

// Página do edital no portal do PNCP. Sem CNPJ, ano ou sequencial não há
// como montar: null.
function linkNoPncp({ orgao_cnpj, ano_compra, sequencial_compra }) {
  if (
    [orgao_cnpj, ano_compra, sequencial_compra].some((parte) => parte == null)
  ) {
    return null;
  }

  return `https://pncp.gov.br/app/editais/${orgao_cnpj}/${ano_compra}/${sequencial_compra}`;
}

// Links de um edital salvo. O original é o sistema onde a licitação
// acontece; quando o PNCP não informa, vale a página do edital no próprio
// PNCP.
function links(dados) {
  const linkPncp = linkNoPncp(dados);

  return {
    // O PNCP aceita qualquer texto no link ("CONFORME EDITAL"): só vale se
    // for endereço de verdade.
    link_original:
      participacao.linkValido(dados.link_sistema_origem) ?? linkPncp,
    link_pncp: linkPncp,
  };
}

// Devolve o edital completo para mostrar: os dados dele, os itens, os
// arquivos, os ramos com nome e os links. Devolve null se não existir.
// Vale também para edital já encerrado.
async function buscarPorId(id) {
  // Um id que não é uuid não existe: nem pergunta ao banco, que daria erro.
  if (typeof id !== "string" || !FORMATO_DE_UUID.test(id)) return null;

  const encontrados = await database.query({
    text: "SELECT * FROM editais WHERE id = $1;",
    values: [id],
  });

  if (encontrados.rowCount === 0) return null;

  // dados_pncp (o JSON bruto) e busca são de uso interno. exigencias segue
  // como está guardada ({ situacao, versao, exigencias }), não como a lista
  // de oportunidades devolve: quem conta pendências passa por paraLista
  // (models/exigencias-lidas.js).
  const { dados_pncp, busca, ramos, ...dados } = encontrados.rows[0];

  const itens = await database.query({
    text: `
      SELECT
        id, numero_item, descricao, quantidade, valor_unitario_estimado,
        valor_total, unidade_medida, material_ou_servico, orcamento_sigiloso,
        tipo_beneficio, tipo_beneficio_nome, catalogo_codigo_item,
        ncm_nbs_codigo
      FROM itens
      WHERE edital_id = $1
      ORDER BY numero_item;
    `,
    values: [id],
  });

  const arquivos = await database.query({
    text: `
      SELECT
        id, sequencial_documento, titulo, tipo_documento_id,
        tipo_documento_nome, url, data_publicacao_pncp
      FROM arquivos
      WHERE edital_id = $1
      ORDER BY sequencial_documento;
    `,
    values: [id],
  });

  // Depois do edital carregado: filtro puxa edital.links (evita require circular).
  const elegibilidade = await require("./filtro.js").elegibilidadeDoEdital(id);

  const completo = {
    ...comNumeros(dados, ["valor_total_estimado", "valor_total_homologado"]),
    ramos: ramosComNome(ramos),
    ...links(dados),
    itens: itens.rows.map((linha) =>
      comNumeros(linha, [
        "quantidade",
        "valor_unitario_estimado",
        "valor_total",
      ]),
    ),
    arquivos: arquivos.rows,
    elegibilidade: elegibilidade?.decisao ?? null,
    // O estado na plataforma de origem (models/confirmacao-na-origem.js).
    fase_na_origem: elegibilidade?.origem ?? null,
    data_encerramento_proposta:
      elegibilidade?.dataEncerramentoProposta ??
      dados.data_encerramento_proposta,
  };

  return {
    ...completo,
    como_participar: participacao.comoParticipar(completo),
  };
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
exports.candidatosARevalidacao = candidatosARevalidacao;
exports.marcarSumidos = marcarSumidos;
exports.situacaoAtual = situacaoAtual;
exports.contarSemDetalhesColetados = contarSemDetalhesColetados;
exports.contarAbertosSemGarantia = contarAbertosSemGarantia;
exports.ramosComNome = ramosComNome;
exports.links = links;
exports.atualizarBusca = atualizarBusca;
exports.colocarFusoDeBrasilia = colocarFusoDeBrasilia;
exports.pendentesDeDetalhes = pendentesDeDetalhes;
exports.existentes = existentes;
exports.marcarDetalhesColetados = marcarDetalhesColetados;
exports.contarAbertos = contarAbertos;
exports.contarComGarantia = contarComGarantia;
exports.salvar = salvar;
exports.situacaoDoPrazo = situacaoDoPrazo;
exports.estaAberto = estaAberto;
