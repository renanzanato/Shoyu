// As certidões da empresa consultadas na Infosimples (infra/infosimples.js):
// federal, FGTS e trabalhista. A página inicial consulta assim que acha a
// empresa pelo CNPJ, e o checklist do edital ao abrir, se ainda faltar; cada
// consulta fica guardada na tabela certidoes. Para não gastar à toa:
// - certidão regular que ainda vale não é consultada de novo;
// - consulta cobrada que não trouxe certidão, ou trouxe certidão positiva,
//   espera 24 horas para repetir (a página consulta sozinha ao abrir o
//   checklist; sem isso, empresa com pendência pagaria a cada visita);
// - o Shoyu inteiro faz no máximo CERTIDOES_POR_DIA consultas em 24 horas
//   (qualquer pessoa pode digitar qualquer CNPJ, e cada consulta custa).
// Ver docs/certidoes-automaticas.md.
const database = require("../infra/database.js");
const infosimples = require("../infra/infosimples.js");

const DIA_MS = 24 * 60 * 60 * 1000;

// A Infosimples apaga o PDF do comprovante depois de 7 dias.
const COMPROVANTE_DURA_MS = 7 * DIA_MS;

// Códigos da Infosimples que são cobrados (ver a tabela da documentação).
// Os outros são falhas passageiras: dá para tentar de novo logo.
const COBRADOS = new Set([200, 606, 607, 608, 611, 612, 619, 620]);

const MENSAGENS = {
  nao_emitida:
    "O site oficial não emitiu a certidão. Tire pelo site oficial e marque à mão.",
  passageira: "O site oficial não respondeu agora. Tente de novo mais tarde.",
  ha_pouco:
    "Já consultada nas últimas 24 horas sem sucesso. Tente amanhã ou tire pelo site oficial.",
  limite:
    "O Shoyu atingiu o limite de consultas de hoje. Tente de novo amanhã.",
};

function limitePadrao() {
  return Number(process.env.CERTIDOES_POR_DIA ?? 60);
}

function dataEmBrasilia(momento) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(momento);
}

function textoDaData(valor) {
  if (valor === null) return null;
  if (typeof valor === "string") return valor.slice(0, 10);

  // O pg devolve date como Date na meia-noite local.
  const ano = valor.getFullYear();
  const mes = String(valor.getMonth() + 1).padStart(2, "0");
  const dia = String(valor.getDate()).padStart(2, "0");

  return `${ano}-${mes}-${dia}`;
}

function paraResposta(linha, hoje) {
  const consultadaEm = new Date(linha.consultada_em);

  return {
    documento: linha.documento,
    situacao: linha.regular ? "regular" : "irregular",
    tipo: linha.tipo,
    validade: textoDaData(linha.validade),
    emissao: textoDaData(linha.emissao),
    codigo: linha.codigo,
    comprovante:
      hoje - consultadaEm < COMPROVANTE_DURA_MS ? linha.comprovante : null,
    consultada_em: consultadaEm.toISOString(),
  };
}

// A última certidão (consulta com código 200) de cada documento da
// empresa: { [documento]: { documento, situacao, tipo, validade, emissao,
// codigo, comprovante, consultada_em } }, com situacao "regular" ou
// "irregular". Não consulta nada.
async function daEmpresa(cnpj, { hoje = new Date() } = {}) {
  const resultado = await database.query({
    text: `
      SELECT DISTINCT ON (documento) *
      FROM certidoes
      WHERE cnpj = $1 AND code = 200
      ORDER BY documento, consultada_em DESC;
    `,
    values: [cnpj],
  });

  return Object.fromEntries(
    resultado.rows.map((linha) => [linha.documento, paraResposta(linha, hoje)]),
  );
}

// Consultas cobradas sem certidão regular nas últimas 24 horas (sem
// certidão, ou com certidão positiva), por documento.
async function tentativasRecentes(cnpj, hoje) {
  const resultado = await database.query({
    text: `
      SELECT DISTINCT documento FROM certidoes
      WHERE cnpj = $1 AND code = ANY($2)
        AND (code <> 200 OR regular IS NOT TRUE)
        AND consultada_em > $3;
    `,
    values: [cnpj, [...COBRADOS], new Date(hoje - DIA_MS)],
  });

  return new Set(resultado.rows.map((linha) => linha.documento));
}

async function consultasNoDia(hoje) {
  const resultado = await database.query({
    text: "SELECT count(*)::int AS total FROM certidoes WHERE consultada_em > $1;",
    values: [new Date(hoje - DIA_MS)],
  });

  return resultado.rows[0].total;
}

async function guardar(cnpj, certidao, hoje) {
  await database.query({
    text: `
      INSERT INTO certidoes (cnpj, documento, code, regular, tipo, validade,
        emissao, codigo, comprovante, preco, consultada_em)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);
    `,
    values: [
      cnpj,
      certidao.documento,
      certidao.code,
      certidao.regular,
      certidao.tipo,
      certidao.validade,
      certidao.emissao,
      certidao.codigo,
      certidao.comprovante,
      certidao.preco,
      hoje,
    ],
  });
}

async function empresaExiste(cnpj) {
  const resultado = await database.query({
    text: "SELECT 1 FROM empresas WHERE cnpj = $1;",
    values: [cnpj],
  });

  return resultado.rowCount > 0;
}

// Separa as certidões da empresa: as que valem (não precisam de consulta),
// as consultadas há pouco sem certidão regular (esperam 24 horas) e as que
// precisam de consulta.
async function planejar(cnpj, hoje) {
  const guardadas = await daEmpresa(cnpj, { hoje });
  const recentes = await tentativasRecentes(cnpj, hoje);
  const dia = dataEmBrasilia(hoje);
  const precisam = [];
  const haPouco = [];

  for (const documento of infosimples.DOCUMENTOS_AUTOMATICOS) {
    const guardada = guardadas[documento];

    if (
      guardada?.situacao === "regular" &&
      guardada.validade !== null &&
      guardada.validade >= dia
    ) {
      continue;
    }

    if (recentes.has(documento)) haPouco.push(documento);
    else precisam.push(documento);
  }

  return { guardadas, precisam, haPouco };
}

// As certidões que uma consulta agora pagaria: nem válidas nem consultadas
// há pouco. A página consulta sozinha quando a lista não está vazia. Vazia
// sem o token ou com a empresa não cadastrada.
async function aConsultar(cnpj, { hoje = new Date() } = {}) {
  if (!infosimples.configurada()) return [];
  if (!(await empresaExiste(cnpj))) return [];

  return (await planejar(cnpj, hoje)).precisam;
}

// Consultas em andamento, por CNPJ. A página inicial consulta ao achar a
// empresa e a página do edital ao abrir; se as duas chegam juntas, a
// segunda espera a primeira em vez de pagar as mesmas certidões de novo.
const emAndamento = new Map();

// Consulta as certidões da empresa que precisam de consulta, guarda e
// devolve { certidoes, falhas }: certidoes como em daEmpresa (já com as
// novas); falhas é { [documento]: mensagem } das que não vieram agora.
// Devolve null se a empresa não está cadastrada. Lança
// ErroInfosimplesNaoConfigurada.
function consultar(cnpj, opcoes) {
  if (!emAndamento.has(cnpj)) {
    emAndamento.set(
      cnpj,
      consultarAgora(cnpj, opcoes).finally(() => emAndamento.delete(cnpj)),
    );
  }

  return emAndamento.get(cnpj);
}

async function consultarAgora(
  cnpj,
  { hoje = new Date(), limitePorDia = limitePadrao() } = {},
) {
  if (!infosimples.configurada()) {
    throw new infosimples.ErroInfosimplesNaoConfigurada();
  }

  if (!(await empresaExiste(cnpj))) return null;

  const { guardadas, precisam, haPouco } = await planejar(cnpj, hoje);
  let disponiveis = limitePorDia - (await consultasNoDia(hoje));
  const falhas = {};
  const agora = [];

  for (const documento of haPouco) {
    // Certidão positiva consultada há pouco já aparece no checklist: não
    // precisa de aviso.
    if (!guardadas[documento]) falhas[documento] = MENSAGENS.ha_pouco;
  }

  for (const documento of precisam) {
    if (disponiveis <= 0) {
      falhas[documento] = MENSAGENS.limite;
    } else {
      disponiveis--;
      agora.push(documento);
    }
  }

  await Promise.all(
    agora.map(async (documento) => {
      let certidao;

      try {
        certidao = await infosimples.consultarCertidao(documento, cnpj);
      } catch (erro) {
        if (!(erro instanceof infosimples.ErroInfosimplesIndisponivel)) {
          throw erro;
        }

        falhas[documento] = MENSAGENS.passageira;
        return;
      }

      await guardar(cnpj, certidao, hoje);

      if (certidao.code !== 200) {
        falhas[documento] = COBRADOS.has(certidao.code)
          ? MENSAGENS.nao_emitida
          : MENSAGENS.passageira;
      }
    }),
  );

  return { certidoes: await daEmpresa(cnpj, { hoje }), falhas };
}

exports.daEmpresa = daEmpresa;
exports.consultar = consultar;
exports.aConsultar = aConsultar;
