const database = require("../infra/database.js");
const { cifrar, decifrar } = require("../infra/cofre.js");
const navegador = require("../infra/navegador.js");
const comprasGov = require("../infra/compras-gov.js");
const acoesNaPlataforma = require("./acoes-na-plataforma.js");
const cofre = require("./cofre.js");
const empresaDoUsuario = require("./empresa-do-usuario.js");

// A Sessão na plataforma (issue #96, ADR 0003): o Shoyu entra no
// Compras.gov.br como a empresa, com a credencial do cofre, num navegador
// com perfil próprio da empresa (infra/navegador.js).
//
// - Primeira entrada: o CPF e a senha do cofre; o gov.br pede o segundo
//   fator (aprovar no app gov.br, ou o código dele, que a pessoa digita no
//   painel). O Shoyu marca "não pedir de novo neste navegador", e o perfil
//   vira dispositivo confiável.
// - Depois: com o login caído, o Shoyu entra de novo sozinho, com o cofre e
//   o perfil confiável, sem o celular.
// - Revogar (apagar ou trocar a credencial, trocar de empresa) apaga o
//   perfil e desliga o navegador (models/perfis-do-navegador.js).
// - Cada passo vai para o histórico, com a foto da tela
//   (models/acoes-na-plataforma.js, issue #97).
//
// O navegador só fica ligado no meio do login, esperando a pessoa. Entrou
// ou parou: desliga, e o perfil fica salvo.
//
// Estados: entrando, aguardando_aprovacao, aguardando_codigo, pronta (o
// perfil está logado como a empresa) e parou (com o motivo, para a pessoa).

// O navegador desliga sozinho em 10 minutos (infra/navegador.js); a espera
// acaba um pouco antes.
const MINUTOS_DE_ESPERA = 9;
// Uma chamada por vez em cada sessão: duas no mesmo navegador se atropelam.
const SEGUNDOS_OCUPADA = 120;

const MOTIVOS = {
  captcha:
    "O gov.br mostrou o desafio anti-robô. O Shoyu não contorna: tente de novo daqui a pouco.",
  credencial_recusada:
    "O gov.br não aceitou o CPF ou a senha guardados. Confira e guarde a credencial de novo.",
  codigo_recusado:
    "O gov.br não aceitou o código. Tente de novo com o código que aparece no app agora.",
  sem_acesso_a_empresa:
    "O CPF entrou no Compras.gov.br, mas não como a sua empresa. Confira se ele representa o CNPJ lá.",
  tela_desconhecida:
    "O Shoyu encontrou uma tela que não conhece e parou, sem adivinhar.",
  tela_parada: "A tela não andou, e o Shoyu parou sem repetir nada.",
  tempo_esgotado:
    "A espera pela aprovação passou do tempo. Tente de novo e aprove no app gov.br.",
  navegador: "O navegador do Shoyu não respondeu. Tente de novo daqui a pouco.",
};

class ErroDaSessao extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDaSessao";
  }
}

class ErroSemNavegador extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroSemNavegador";
  }
}

function paraResposta(linha) {
  if (!linha) return null;

  return {
    estado: linha.estado,
    motivo: linha.motivo ? (MOTIVOS[linha.motivo] ?? null) : null,
    pronta_em: linha.pronta_em,
    atualizada_em: linha.atualizada_em,
  };
}

// O endereço do navegador ligado só existe cifrado, preso à linha.
function contextoDoEndereco(sessaoId) {
  return `sessao-na-plataforma:${sessaoId}`;
}

async function viva(usuarioId, empresaId) {
  const resultado = await database.query({
    text: `
      SELECT * FROM sessoes_na_plataforma
      WHERE usuario_id = $1 AND empresa_id = $2 AND estado <> 'revogada';
    `,
    values: [usuarioId, empresaId],
  });

  return resultado.rows[0] ?? null;
}

async function criar(usuarioId, empresaId) {
  const perfilId = await navegador.criarPerfil();
  const resultado = await database.query({
    text: `
      INSERT INTO sessoes_na_plataforma
        (usuario_id, empresa_id, perfil_id, estado)
      VALUES ($1, $2, $3, 'entrando')
      ON CONFLICT (usuario_id, empresa_id) WHERE estado <> 'revogada'
        DO NOTHING
      RETURNING *;
    `,
    values: [usuarioId, empresaId, perfilId],
  });

  if (resultado.rows[0]) return resultado.rows[0];

  // Outra chamada criou a sessão ao mesmo tempo: fica a dela.
  await navegador.apagarPerfil(perfilId);

  return viva(usuarioId, empresaId);
}

async function ocupar(sessaoId) {
  const resultado = await database.query({
    text: `
      UPDATE sessoes_na_plataforma
      SET ocupada_ate = now() + make_interval(secs => $2)
      WHERE id = $1 AND estado <> 'revogada'
        AND (ocupada_ate IS NULL OR ocupada_ate < now())
      RETURNING *;
    `,
    values: [sessaoId, SEGUNDOS_OCUPADA],
  });

  return resultado.rows[0] ?? null;
}

// Grava o fim de uma chamada e solta a sessão. Uma sessão revogada no meio
// fica revogada.
async function gravar(sessaoId, { estado, motivo = null, ligado = null }) {
  const resultado = await database.query({
    text: `
      UPDATE sessoes_na_plataforma
      SET
        estado = $2,
        motivo = $3,
        navegador_id = $4,
        endereco = $5,
        ligado_em = CASE WHEN $4::text IS NULL THEN NULL
          ELSE coalesce(ligado_em, now()) END,
        pronta_em = CASE WHEN $2 = 'pronta' THEN now() ELSE pronta_em END,
        ocupada_ate = NULL,
        atualizada_em = now()
      WHERE id = $1 AND estado <> 'revogada'
      RETURNING *;
    `,
    values: [
      sessaoId,
      estado,
      motivo,
      ligado?.id ?? null,
      ligado
        ? cifrar({ endereco: ligado.endereco }, contextoDoEndereco(sessaoId))
        : null,
    ],
  });

  return resultado.rows[0] ?? null;
}

async function desligar(navegadorId) {
  try {
    await navegador.encerrar(navegadorId);
  } catch (erro) {
    // Desliga sozinho no tempo dele (infra/navegador.js).
    console.error(`Navegador não desligou agora: ${erro.message}`);
  }
}

function esperaVencida(linha) {
  return (
    linha.ligado_em &&
    Date.now() - new Date(linha.ligado_em).getTime() >
      MINUTOS_DE_ESPERA * 60_000
  );
}

// Uma volta do login: liga o navegador (ou reconecta no que está esperando
// a pessoa), anda pelas telas e grava onde parou.
async function andar(linha, { credencial, cnpj, codigo }) {
  if (linha.navegador_id && esperaVencida(linha)) {
    await desligar(linha.navegador_id);

    return gravar(linha.id, { estado: "parou", motivo: "tempo_esgotado" });
  }

  let ligado = null;
  let resultado;
  let conexao = null;

  try {
    if (linha.navegador_id) {
      const { endereco } = decifrar(
        linha.endereco,
        contextoDoEndereco(linha.id),
      );
      ligado = { id: linha.navegador_id, endereco };
    } else {
      ligado = await navegador.abrir(linha.perfil_id);
    }

    conexao = await navegador.conectar(ligado);
    resultado = await comprasGov.avancar(conexao.pagina, {
      cpf: credencial.cpf,
      senha: credencial.senha,
      cnpj,
      codigo,
      comecar: !linha.navegador_id,
      registrar: ({ acao, motivo, endereco, tela }) =>
        acoesNaPlataforma.registrar(
          {
            sessaoId: linha.id,
            usuarioId: linha.usuario_id,
            empresaId: linha.empresa_id,
          },
          {
            acao,
            detalhe: motivo ? (MOTIVOS[motivo] ?? null) : null,
            endereco,
            tela,
          },
        ),
    });
  } catch (erro) {
    // Só o tipo e, do navegador, a mensagem: nenhuma das duas leva a
    // credencial nem o endereço (infra/navegador.js, infra/compras-gov.js).
    console.error(
      `A Sessão na plataforma ${linha.id} parou: ${erro.name}${
        erro instanceof navegador.ErroDoNavegador ? `: ${erro.message}` : ""
      }`,
    );
    resultado = { estado: "parou", motivo: "navegador" };
  } finally {
    await conexao?.desconectar().catch(() => {});
  }

  if (resultado.estado.startsWith("aguardando_")) {
    return gravar(linha.id, { estado: resultado.estado, ligado });
  }

  if (ligado) await desligar(ligado.id);

  return gravar(linha.id, {
    estado: resultado.estado === "logada" ? "pronta" : "parou",
    motivo: resultado.motivo,
  });
}

// A Sessão na plataforma da empresa que o Usuário acompanha, para o painel,
// ou null.
async function situacao(usuarioId) {
  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);

  return paraResposta(await viva(usuarioId, empresa.id));
}

// Entra (ou confere a entrada) no Compras.gov.br como a empresa. Na
// primeira vez, para esperando a aprovação no app gov.br ou o código; a
// pessoa chama de novo para continuar (com `codigo`, o do app). Devolve a
// situação.
async function entrar(usuarioId, { codigo } = {}) {
  if (!navegador.configurado() || !comprasGov.configurado()) {
    throw new ErroSemNavegador(
      "A Sessão na plataforma não está configurada: NAVEGADOR_PROVEDOR e COMPRAS_GOV_ENTRADA.",
    );
  }

  if (codigo !== undefined && !/^\d{6}$/.test(String(codigo))) {
    throw new ErroDaSessao("O código do app gov.br tem 6 números.");
  }

  const empresa = await empresaDoUsuario.exigirEmpresa(usuarioId);
  const credencial = await cofre.abrirParaEntrar(usuarioId, empresa.id);

  if (!credencial) {
    throw new ErroDaSessao(
      "Guarde a credencial antes de o Shoyu entrar no Compras.gov.br.",
    );
  }

  const atual = await viva(usuarioId, empresa.id);

  if (codigo !== undefined && atual?.estado !== "aguardando_codigo") {
    throw new ErroDaSessao("O gov.br não está pedindo o código agora.");
  }

  const existente = atual ?? (await criar(usuarioId, empresa.id));

  const ocupada = await ocupar(existente.id);

  // Outra chamada está andando no mesmo navegador: devolve onde está.
  if (!ocupada) return paraResposta(existente);

  const linha = await andar(ocupada, {
    credencial,
    cnpj: empresa.cnpj,
    codigo: codigo === undefined ? undefined : String(codigo),
  });

  return paraResposta(linha ?? (await viva(usuarioId, empresa.id)));
}

module.exports = {
  situacao,
  entrar,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
  ErroDaSessao,
  ErroSemNavegador,
  ErroDoCofre: cofre.ErroDoCofre,
};
