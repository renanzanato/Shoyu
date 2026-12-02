const database = require("../infra/database.js");
const { cifrar, decifrar } = require("../infra/cofre.js");
const navegador = require("../infra/navegador.js");
const comprasGov = require("../infra/compras-gov.js");
const acoesNaPlataforma = require("./acoes-na-plataforma.js");
const assinatura = require("./assinatura.js");
const avisos = require("./avisos.js");
const planos = require("./planos.js");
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
// - Parar e chamar a pessoa (issue #98): quando a tela foge do esperado, o
//   Shoyu para, não repete nada e manda um Aviso (painel e e-mail). Com
//   captcha ou código, o navegador fica ligado e a pessoa resolve pela tela
//   ao vivo; o Shoyu continua de onde ela deixou.
//
// - Só no Plano pago (R$ 90 por mês, ADR 0003): entrar e operar são a
//   única porta do Shoyu para a plataforma, e por elas passam o
//   acompanhamento da disputa, o envio da Proposta e o Lance. No gratuito,
//   entrar recusa (ErroDoPlano) e operar não começa ("plano_gratuito").
//   Ver a situação e guardar a credencial continuam livres.
//
// Estados: entrando, aguardando_aprovacao, aguardando_codigo,
// aguardando_pessoa (captcha), pronta (o perfil está logado como a
// empresa) e parou (com o motivo, para a pessoa).

// O navegador desliga sozinho em 10 minutos (infra/navegador.js); a espera
// acaba um pouco antes.
const MINUTOS_DE_ESPERA = 9;
// Uma chamada por vez em cada sessão: duas no mesmo navegador se atropelam.
const SEGUNDOS_OCUPADA = 120;
// Ler a sessão pública ou enviar algo nela leva mais: login, as
// participações e uma tela por compra. Fica ocupada pelo tempo máximo do
// navegador ligado (infra/navegador.js).
const SEGUNDOS_OPERANDO = 600;

const MOTIVOS = {
  captcha:
    "O gov.br mostrou o desafio anti-robô. O Shoyu não contorna: resolva você na tela ao vivo.",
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

// Os estados em que o Shoyu chama a pessoa com um Aviso (issue #98).
// Esperar a aprovação no celular não chama: é a primeira entrada, e a
// pessoa está no painel.
const CHAMAM_A_PESSOA = ["parou", "aguardando_pessoa", "aguardando_codigo"];
// Os estados com a tela ao vivo, para a pessoa resolver no navegador.
const COM_TELA_AO_VIVO = ["aguardando_pessoa", "aguardando_codigo"];

class ErroDaSessao extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroDaSessao";
  }
}

class ErroDoPlano extends Error {
  constructor() {
    super(
      `O Shoyu só entra no Compras.gov.br, acompanha a disputa e envia a Proposta no plano de ${planos.precoPorMes()}. Assine na aba Acesso.`,
    );
    this.name = "ErroDoPlano";
  }
}

class ErroSemNavegador extends Error {
  constructor(message) {
    super(message);
    this.name = "ErroSemNavegador";
  }
}

function motivoParaPessoa(motivo) {
  return motivo ? (MOTIVOS[motivo] ?? null) : null;
}

// A situação para o painel. `tela_ao_vivo`: o endereço da tela ao vivo do
// navegador, quando a pessoa precisa resolver algo nele; só vai para quem
// entregou a credencial, nunca para o banco.
async function paraResposta(linha) {
  if (!linha) return null;

  let telaAoVivo = null;

  if (COM_TELA_AO_VIVO.includes(linha.estado) && linha.navegador_id) {
    try {
      telaAoVivo = await navegador.telaAoVivo(linha.navegador_id);
    } catch (erro) {
      console.error(`Sem a tela ao vivo agora: ${erro.message}`);
    }
  }

  return {
    estado: linha.estado,
    motivo: motivoParaPessoa(linha.motivo),
    pronta_em: linha.pronta_em,
    atualizada_em: linha.atualizada_em,
    tela_ao_vivo: telaAoVivo,
  };
}

// Chama a pessoa quando a sessão passa a parar ou a precisar dela. Esperar
// de novo no mesmo estado (o painel pergunta a cada tantos segundos) não
// chama outra vez; parar de novo, depois de tentar, chama.
async function chamarAPessoa(antes, depois) {
  if (!depois || !CHAMAM_A_PESSOA.includes(depois.estado)) return;
  if (antes.estado === depois.estado && depois.estado !== "parou") return;

  await avisos.registrarSessao({
    usuarioId: depois.usuario_id,
    empresaId: depois.empresa_id,
    sessaoId: depois.id,
    chamouEm: depois.atualizada_em,
    estado: depois.estado,
    motivo: motivoParaPessoa(depois.motivo),
  });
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

async function ocupar(sessaoId, segundos = SEGUNDOS_OCUPADA) {
  const resultado = await database.query({
    text: `
      UPDATE sessoes_na_plataforma
      SET ocupada_ate = now() + make_interval(secs => $2)
      WHERE id = $1 AND estado <> 'revogada'
        AND (ocupada_ate IS NULL OR ocupada_ate < now())
      RETURNING *;
    `,
    values: [sessaoId, segundos],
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
//
// `tarefa(pagina, registrar, { cpf })`, se vier, roda no navegador logado como a
// empresa, antes de desligar (models/sessao-publica.js). O que ela devolve
// fica em `execucao` ({ comecou, feito, retorno }). Se a tela fugir do esperado (ErroDaTela), a sessão
// para e chama a pessoa, como no login.
async function andar(
  linha,
  { credencial, cnpj, codigo, tarefa, execucao = {} },
) {
  if (linha.navegador_id && esperaVencida(linha)) {
    await desligar(linha.navegador_id);
    const depois = await gravar(linha.id, {
      estado: "parou",
      motivo: "tempo_esgotado",
    });
    await chamarAPessoa(linha, depois);

    return depois;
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
    const daSessao = {
      sessaoId: linha.id,
      usuarioId: linha.usuario_id,
      empresaId: linha.empresa_id,
    };
    resultado = await comprasGov.avancar(conexao.pagina, {
      cpf: credencial.cpf,
      senha: credencial.senha,
      cnpj,
      codigo,
      comecar: !linha.navegador_id,
      registrar: ({ acao, motivo, endereco, tela }) =>
        acoesNaPlataforma.registrar(daSessao, {
          acao,
          detalhe: motivoParaPessoa(motivo),
          endereco,
          tela,
        }),
    });

    if (resultado.estado === "logada" && tarefa) {
      try {
        execucao.comecou = true;
        execucao.retorno = await tarefa(
          conexao.pagina,
          ({ acao, detalhe, endereco, tela }) =>
            acoesNaPlataforma.registrar(daSessao, {
              acao,
              detalhe,
              endereco,
              tela,
            }),
          // Para cobrir o CPF nas fotos da tela.
          { cpf: credencial.cpf },
        );
        execucao.feito = true;
      } catch (erro) {
        if (!(erro instanceof comprasGov.ErroDaTela)) throw erro;

        // A mensagem da tela é do Shoyu, sem nada da credencial.
        await acoesNaPlataforma.registrar(daSessao, {
          acao: "parou",
          detalhe: `${MOTIVOS.tela_desconhecida} ${erro.message}`,
          endereco: null,
          tela: null,
        });
        resultado = { estado: "parou", motivo: "tela_desconhecida" };
      }
    }
  } catch (erro) {
    // Só o tipo e, do navegador, a mensagem: nenhuma das duas leva a
    // credencial nem o endereço (infra/navegador.js, infra/compras-gov.js).
    console.error(
      `A Sessão na plataforma ${linha.id} parou: ${erro.name}${
        erro instanceof navegador.ErroDoNavegador ? `: ${erro.message}` : ""
      }`,
    );
    resultado = { estado: "parou", motivo: "navegador" };
    // No histórico também, sem a tela: o navegador não respondeu.
    await acoesNaPlataforma
      .registrar(
        {
          sessaoId: linha.id,
          usuarioId: linha.usuario_id,
          empresaId: linha.empresa_id,
        },
        { acao: "parou", detalhe: motivoParaPessoa("navegador") },
      )
      .catch(() => {});
  } finally {
    await conexao?.desconectar().catch(() => {});
  }

  let depois;

  if (resultado.estado.startsWith("aguardando_")) {
    depois = await gravar(linha.id, {
      estado: resultado.estado,
      motivo: resultado.motivo ?? null,
      ligado,
    });
  } else {
    if (ligado) await desligar(ligado.id);
    depois = await gravar(linha.id, {
      estado: resultado.estado === "logada" ? "pronta" : "parou",
      motivo: resultado.motivo,
    });
  }

  await chamarAPessoa(linha, depois);

  return depois;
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

  if ((await assinatura.planoDaEmpresa(empresa.id)) !== "pago") {
    throw new ErroDoPlano();
  }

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

// Usa a Sessão na plataforma pronta da empresa para uma `tarefa(pagina,
// registrar, { cpf })` no navegador logado (issue #70): liga o navegador com o
// perfil, reloga sozinho se o login caiu, roda a tarefa e desliga. Não
// começa nada se a sessão não está pronta (a pessoa precisa entrar antes,
// ou ela parou) nem se outra chamada está nela.
//
// Devolve { feito: true, retorno } quando a tarefa rodou até o fim, ou
// { feito: false, motivo }: "plano_gratuito" (a empresa não está no Plano
// pago: nada começa), "sem_sessao", "ocupada", "nao_comecou" (o
// login parou antes da tarefa e já chamou a pessoa: nada da tarefa chegou
// à plataforma) ou "parou" (a tarefa começou e a sessão parou no meio; o
// que ela fez até ali está no histórico).
async function operar({ usuarioId, empresaId, cnpj }, tarefa) {
  if ((await assinatura.planoDaEmpresa(empresaId)) !== "pago") {
    return { feito: false, motivo: "plano_gratuito" };
  }

  const atual = await viva(usuarioId, empresaId);

  if (atual?.estado !== "pronta" || !navegador.configurado()) {
    return { feito: false, motivo: "sem_sessao" };
  }

  const credencial = await cofre.abrirParaEntrar(usuarioId, empresaId);

  if (!credencial) return { feito: false, motivo: "sem_sessao" };

  const ocupada = await ocupar(atual.id, SEGUNDOS_OPERANDO);

  if (!ocupada) return { feito: false, motivo: "ocupada" };

  const execucao = { comecou: false, feito: false, retorno: undefined };
  const depois = await andar(ocupada, { credencial, cnpj, tarefa, execucao });

  if (execucao.feito && depois?.estado === "pronta") {
    return { feito: true, retorno: execucao.retorno };
  }

  return {
    feito: false,
    motivo: execucao.comecou ? "parou" : "nao_comecou",
  };
}

module.exports = {
  situacao,
  entrar,
  operar,
  ErroSemEmpresaAcompanhada: empresaDoUsuario.ErroSemEmpresaAcompanhada,
  ErroDaSessao,
  ErroDoPlano,
  ErroSemNavegador,
  ErroDoCofre: cofre.ErroDoCofre,
};
