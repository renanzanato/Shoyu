// Sanções da empresa que ainda valem, no CEIS e no CNEP (infra/
// transparencia.js). A consulta fica guardada por 24 horas na tabela
// empresas; se o Portal estiver fora do ar, vale a última guardada. Sem a
// chave do Portal, nada é consultado e a situação é "nao_conferido".
const database = require("../infra/database.js");
const transparencia = require("../infra/transparencia.js");

const VALIDADE_DA_CONSULTA_MS = 24 * 60 * 60 * 1000;

// A data (AAAA-MM-DD) em Brasília.
function dataEmBrasilia(momento) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
  }).format(momento);
}

function naoConferido() {
  return { situacao: "nao_conferido", sancoes: [], conferidas_em: null };
}

// Das sanções guardadas, as que valem hoje: sem fim, ou que terminam hoje
// ou depois.
function resultado(todas, conferidasEm, hoje) {
  const dia = dataEmBrasilia(hoje);
  const ativas = todas.filter(
    (sancao) => sancao.fim === null || sancao.fim >= dia,
  );

  return {
    situacao: ativas.length > 0 ? "com_sancoes" : "sem_sancoes",
    sancoes: ativas,
    conferidas_em: new Date(conferidasEm).toISOString(),
  };
}

// As sanções ativas da empresa com esse CNPJ (já validado e cadastrado):
// { situacao, sancoes, conferidas_em }, com situacao "com_sancoes",
// "sem_sancoes" ou "nao_conferido". Nunca lança por causa do Portal.
async function daEmpresa(cnpj, { hoje = new Date() } = {}) {
  if (!transparencia.configurada()) return naoConferido();

  const encontrada = await database.query({
    text: "SELECT sancoes, sancoes_conferidas_em FROM empresas WHERE cnpj = $1;",
    values: [cnpj],
  });

  if (encontrada.rowCount === 0) return naoConferido();

  const guardada = encontrada.rows[0];
  const conferidaHaPouco =
    guardada.sancoes_conferidas_em !== null &&
    hoje - guardada.sancoes_conferidas_em < VALIDADE_DA_CONSULTA_MS;

  if (conferidaHaPouco) {
    return resultado(guardada.sancoes, guardada.sancoes_conferidas_em, hoje);
  }

  let todas;

  try {
    todas = await transparencia.consultarSancoes(cnpj);
  } catch (erro) {
    if (!(erro instanceof transparencia.ErroTransparenciaIndisponivel)) {
      throw erro;
    }

    // Fora do ar: a última consulta, por mais antiga que seja, é melhor que
    // nenhuma (a data dela vai junto).
    return guardada.sancoes_conferidas_em === null
      ? naoConferido()
      : resultado(guardada.sancoes, guardada.sancoes_conferidas_em, hoje);
  }

  await database.query({
    text: `
      UPDATE empresas SET sancoes = $2, sancoes_conferidas_em = $3
      WHERE cnpj = $1;
    `,
    values: [cnpj, JSON.stringify(todas), hoje],
  });

  return resultado(todas, hoje, hoje);
}

exports.daEmpresa = daEmpresa;
