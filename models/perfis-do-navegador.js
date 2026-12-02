const database = require("../infra/database.js");
const navegador = require("../infra/navegador.js");

// Revogar a Sessão na plataforma (issue #96): quando a credencial sai do
// cofre (apagada, trocada, ou a pessoa deixa a empresa), o perfil do
// navegador com o dispositivo confiável sai junto, e o navegador ligado é
// desligado.
//
// Em dois tempos, para a credencial nunca ficar presa a um provedor fora do
// ar: `revogar` marca a linha no banco (na mesma hora em que a credencial
// sai), e `apagarRevogados` apaga no provedor. Quem revoga chama os dois em
// seguida; o que falhar fica para o cron (`modo=perfis`).

// Marca como revogadas as sessões do Usuário: de uma empresa
// (`empresaId`), de todas menos uma (`excetoEmpresaId`), ou de todas.
async function revogar(usuarioId, { empresaId, excetoEmpresaId } = {}) {
  await database.query({
    text: `
      UPDATE sessoes_na_plataforma
      SET estado = 'revogada', endereco = NULL, atualizada_em = now()
      WHERE usuario_id = $1
        AND estado <> 'revogada'
        AND ($2::uuid IS NULL OR empresa_id = $2)
        AND ($3::uuid IS NULL OR empresa_id <> $3);
    `,
    values: [usuarioId, empresaId ?? null, excetoEmpresaId ?? null],
  });
}

async function apagarUm(linha) {
  if (linha.navegador_id) await navegador.encerrar(linha.navegador_id);
  await navegador.apagarPerfil(linha.perfil_id);
  await database.query({
    text: "DELETE FROM sessoes_na_plataforma WHERE id = $1;",
    values: [linha.id],
  });
}

// Apaga no provedor os perfis revogados: os do Usuário (`usuarioId`, logo
// depois de revogar) ou, no cron, os mais antigos, até `limite`. Devolve
// { apagados, falhas, proximo, restantes }; sem navegador configurado, não
// tenta nada (sem_navegador: true).
async function apagarRevogados({ usuarioId, limite = 50 } = {}) {
  if (!navegador.configurado()) {
    return {
      apagados: 0,
      falhas: 0,
      sem_navegador: true,
      proximo: null,
      restantes: 0,
    };
  }

  const pendentes = await database.query({
    text: `
      SELECT id, perfil_id, navegador_id FROM sessoes_na_plataforma
      WHERE estado = 'revogada' AND ($1::uuid IS NULL OR usuario_id = $1)
      ORDER BY atualizada_em, id
      LIMIT $2;
    `,
    values: [usuarioId ?? null, limite],
  });

  let apagados = 0;
  let falhas = 0;

  for (const linha of pendentes.rows) {
    try {
      await apagarUm(linha);
      apagados++;
    } catch (erro) {
      // Fica revogada: a próxima rodada tenta de novo. O erro do navegador
      // não leva o endereço (infra/navegador.js).
      console.error(
        `Perfil do navegador ainda não apagado (sessão ${linha.id}): ${erro.message}`,
      );
      falhas++;
    }
  }

  const restantes = await database.query(
    "SELECT count(*)::int AS total FROM sessoes_na_plataforma WHERE estado = 'revogada';",
  );

  return {
    apagados,
    falhas,
    proximo: null,
    restantes: restantes.rows[0].total,
  };
}

// Revoga e já tenta apagar no provedor. Não lança: a credencial já saiu, e
// o que o provedor recusar fica para o cron.
async function revogarJa(usuarioId, filtro) {
  await revogar(usuarioId, filtro);

  try {
    await apagarRevogados({ usuarioId });
  } catch (erro) {
    console.error(`Revogação adiada para o cron: ${erro.message}`);
  }
}

module.exports = { revogarJa, apagarRevogados };
