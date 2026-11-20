import database from "infra/database.js";
import coleta from "models/coleta.js";
import edital from "models/edital.js";
import filtro from "models/filtro.js";

async function status(request, response) {
  const versao = await database.query("SHOW server_version;");
  const conexoesMaximas = await database.query("SHOW max_connections;");
  const conexoesAbertas = await database.query({
    text: "SELECT count(*)::int AS total FROM pg_stat_activity WHERE datname = $1;",
    values: [process.env.POSTGRES_DB],
  });

  response.status(200).json({
    atualizadoEm: new Date().toISOString(),
    dependencias: {
      banco: {
        versao: versao.rows[0].server_version,
        conexoesMaximas: parseInt(conexoesMaximas.rows[0].max_connections),
        conexoesAbertas: conexoesAbertas.rows[0].total,
      },
    },
    editais: {
      abertos: await edital.contarAbertos(),
      // Os abertos que a busca mostra: conferidos no PNCP nas últimas
      // horasDeGarantia. Se a coleta parar, este número cai.
      comGarantia: await edital.contarComGarantia(filtro.HORAS_DE_GARANTIA),
      horasDeGarantia: filtro.HORAS_DE_GARANTIA,
    },
    ultimaColeta: await coleta.ultima(),
  });
}

export default status;
